package com.faro.wallpapers.web;

import com.faro.wallpapers.model.WallpaperDetail;
import com.faro.wallpapers.model.WallpaperPage;
import com.faro.wallpapers.service.DownloadPayload;
import com.faro.wallpapers.service.ImageLibraries;
import com.faro.wallpapers.service.WallpaperQuery;
import com.faro.wallpapers.service.WallpaperService;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

@RestController
@RequestMapping("/api/wallpapers")
public class WallpaperController {

    private final WallpaperService wallpaperService;
    private final ImageLibraries libraries;

    public WallpaperController(WallpaperService wallpaperService, ImageLibraries libraries) {
        this.libraries = libraries;
        this.wallpaperService = wallpaperService;
    }

    @GetMapping
    public WallpaperPage search(
            @RequestParam(defaultValue = "wallhaven") String source,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String sort,
            @RequestParam(required = false) String range,
            @RequestParam(required = false) String res,
            @RequestParam(required = false) String ratio,
            @RequestParam(required = false) String color,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) String seed) {
        WallpaperQuery query = WallpaperQuery.of(q, category, sort, range, res, ratio, color, page, seed);
        return source.equals("wallhaven") ? wallpaperService.search(query) : libraries.search(source, query.q(), query.page());
    }

    @GetMapping("/{id}")
    public WallpaperDetail detail(@PathVariable String id) {
        return libraries.handles(id) ? libraries.detail(id) : wallpaperService.detail(id);
    }

    /**
     * Streams the original file through Faro so the browser always gets a
     * proper attachment with a readable filename. Nothing is stored on disk.
     */
    @GetMapping("/{id}/file")
    public ResponseEntity<StreamingResponseBody> download(@PathVariable String id) {
        DownloadPayload payload = libraries.handles(id) ? libraries.download(id) : wallpaperService.openDownload(id);

        ContentDisposition disposition = ContentDisposition.attachment()
                .filename(payload.filename(), StandardCharsets.UTF_8)
                .build();

        ResponseEntity.BodyBuilder response = ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(payload.contentType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .cacheControl(CacheControl.noStore());

        if (payload.contentLength() != null) {
            response.contentLength(payload.contentLength());
        }

        StreamingResponseBody body = out -> {
            try (InputStream in = payload.stream()) {
                in.transferTo(out);
            }
        };
        return response.body(body);
    }
}
