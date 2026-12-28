package com.faro.wallpapers.service;

import com.faro.wallpapers.config.CacheConfig;
import com.faro.wallpapers.model.CoverDto;
import com.faro.wallpapers.model.WallpaperDetail;
import com.faro.wallpapers.model.WallpaperPage;
import com.faro.wallpapers.model.WallpaperSummary;
import com.faro.wallpapers.model.WallpaperTag;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

/**
 * Picks the magazine cover for today from the top of the month's 4K pool.
 * The choice is deterministic per UTC day, so every visitor sees the same
 * cover, and it changes at midnight without anyone pressing a button.
 */
@Service
public class CoverService {

    private static final Logger log = LoggerFactory.getLogger(CoverService.class);
    private static final long COMFORTABLE_FILE_SIZE = 3_000_000L;

    private final WallpaperService wallpaperService;
    private final FallbackCatalog fallbackCatalog;

    public CoverService(WallpaperService wallpaperService, FallbackCatalog fallbackCatalog) {
        this.wallpaperService = wallpaperService;
        this.fallbackCatalog = fallbackCatalog;
    }

    @Cacheable(cacheNames = CacheConfig.COVER, key = "'daily'")
    public CoverDto getCover() {
        WallpaperQuery query = WallpaperQuery.of("", "all", "toplist", "1M", "4k", "any", "", 1, null);
        WallpaperPage page = wallpaperService.search(query);

        List<WallpaperSummary> landscape = page.items().stream()
                .filter(item -> item.width() > item.height())
                .toList();
        List<WallpaperSummary> pool = landscape.isEmpty() ? page.items() : landscape;

        if (pool.isEmpty()) {
            WallpaperSummary reserve = fallbackCatalog.allSummaries().getFirst();
            List<String> reserveTags = fallbackCatalog.detail(reserve.id()).tags().stream()
                    .map(WallpaperTag::name)
                    .limit(6)
                    .toList();
            return new CoverDto(reserve, reserveTags, true);
        }

        List<WallpaperSummary> topOfThePile = pool.stream().limit(8).toList();
        List<WallpaperSummary> lightFiles = topOfThePile.stream()
                .filter(item -> item.fileSize() > 0 && item.fileSize() <= COMFORTABLE_FILE_SIZE)
                .toList();
        if (!lightFiles.isEmpty()) {
            topOfThePile = lightFiles;
        }

        int index = Math.floorMod(LocalDate.now(ZoneOffset.UTC).getDayOfYear(), topOfThePile.size());
        WallpaperSummary chosen = topOfThePile.get(index);

        List<String> tagNames = List.of();
        try {
            WallpaperDetail detail = wallpaperService.detail(chosen.id());
            tagNames = detail.tags().stream().map(WallpaperTag::name).limit(6).toList();
        } catch (RuntimeException e) {
            log.debug("Could not load tags for cover piece {}: {}", chosen.id(), e.getMessage());
        }
        return new CoverDto(chosen, tagNames, page.fallback());
    }
}
