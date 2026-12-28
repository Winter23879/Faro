package com.faro.wallpapers.service;

import com.faro.wallpapers.config.CacheConfig;
import com.faro.wallpapers.model.WallpaperDetail;
import com.faro.wallpapers.model.WallpaperPage;
import com.faro.wallpapers.model.WallpaperSummary;
import java.io.InputStream;
import java.net.http.HttpResponse;
import java.util.Locale;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

@Service
public class WallpaperService {

    private static final Logger log = LoggerFactory.getLogger(WallpaperService.class);
    private static final Pattern REMOTE_ID = Pattern.compile("[a-zA-Z0-9]{6}");

    private final WallhavenClient wallhavenClient;
    private final FallbackCatalog fallbackCatalog;

    public WallpaperService(WallhavenClient wallhavenClient, FallbackCatalog fallbackCatalog) {
        this.wallhavenClient = wallhavenClient;
        this.fallbackCatalog = fallbackCatalog;
    }

    /**
     * Searches Wallhaven, falling back to the local reserve shelf if the
     * upstream API is unavailable. The fallback flag travels to the browser
     * so the interface can say so honestly.
     */
    @Cacheable(cacheNames = CacheConfig.WALLPAPERS, key = "#query")
    public WallpaperPage search(WallpaperQuery query) {
        try {
            return wallhavenClient.search(query);
        } catch (UpstreamException e) {
            log.warn("Live search unavailable ({}). Serving the local reserve shelf.", e.getMessage());
            return fallbackCatalog.search(query);
        }
    }

    @Cacheable(cacheNames = CacheConfig.DETAILS, key = "#id")
    public WallpaperDetail detail(String id) {
        if (fallbackCatalog.isLocalId(id)) {
            return fallbackCatalog.detail(id);
        }
        if (id == null || !REMOTE_ID.matcher(id).matches()) {
            throw new WallpaperNotFoundException(String.valueOf(id));
        }
        return wallhavenClient.detail(id);
    }

    public DownloadPayload openDownload(String id) {
        if (fallbackCatalog.isLocalId(id)) {
            return fallbackCatalog.openDownload(id)
                    .orElseThrow(() -> new WallpaperNotFoundException(id));
        }
        if (id == null || !REMOTE_ID.matcher(id).matches()) {
            throw new WallpaperNotFoundException(String.valueOf(id));
        }

        WallpaperDetail detail = wallhavenClient.detail(id);
        WallpaperSummary piece = detail.piece();
        HttpResponse<InputStream> response = wallhavenClient.openOriginal(piece.previewUrl());

        String contentType = response.headers()
                .firstValue("Content-Type")
                .map(value -> value.split(";")[0].trim().toLowerCase(Locale.ROOT))
                .filter(value -> value.startsWith("image/"))
                .orElseGet(() -> piece.fileType() == null ? "image/jpeg" : piece.fileType());

        String extension = extensionFor(contentType, piece.previewUrl());
        String filename = "kurono-" + piece.id() + "-" + piece.width() + "x" + piece.height() + "." + extension;
        Long contentLength = response.headers().firstValueAsLong("Content-Length").isPresent()
                ? response.headers().firstValueAsLong("Content-Length").getAsLong()
                : (piece.fileSize() > 0 ? piece.fileSize() : null);

        return new DownloadPayload(response.body(), contentType, filename, contentLength);
    }

    private String extensionFor(String contentType, String url) {
        return switch (contentType) {
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            case "image/avif" -> "avif";
            case "image/gif" -> "gif";
            case "image/jpeg" -> "jpg";
            default -> {
                String path = url == null ? "" : url.toLowerCase(Locale.ROOT);
                if (path.endsWith(".png")) yield "png";
                if (path.endsWith(".webp")) yield "webp";
                yield "jpg";
            }
        };
    }
}
