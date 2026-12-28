package com.faro.wallpapers.service;

import com.faro.wallpapers.config.CacheConfig;
import com.faro.wallpapers.model.CollectionDto;
import com.faro.wallpapers.model.WallpaperPage;
import com.faro.wallpapers.model.WallpaperSummary;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

/**
 * Six hand-written starting points, each one just a named bundle of search
 * filters. The cover and the count on every card are fetched live.
 */
@Service
public class CollectionService {

    private static final List<Spec> SPECS = List.of(
            new Spec("deep-focus", "Deep Focus",
                    "Dark, low-noise frames for the tab you leave open all day.",
                    new Preset("", "all", "any", "4k", "000000", "toplist", "1y")),
            new Spec("open-road", "Open Road",
                    "Mountains, coastlines and long empty highways. For when the desk starts to feel small.",
                    new Preset("landscape", "general", "landscape", "4k", "", "toplist", "1y")),
            new Spec("soft-light", "Soft Light",
                    "Pale, airy frames that make a bright room feel brighter.",
                    new Preset("", "all", "any", "4k", "ffffff", "toplist", "1y")),
            new Spec("after-hours", "After Hours",
                    "Cities at night, wet streets and the occasional neon puddle.",
                    new Preset("city night", "all", "landscape", "4k", "", "toplist", "1y")),
            new Spec("quiet-type", "Quiet Type",
                    "Minimal compositions with room to breathe. Nothing here is shouting for attention.",
                    new Preset("minimal", "general", "landscape", "4k", "", "toplist", "1y")),
            new Spec("ink-and-frame", "Ink & Frame",
                    "Anime frames picked for composition first. You would be surprised how well they sit behind a spreadsheet.",
                    new Preset("", "anime", "any", "4k", "", "toplist", "1y"))
    );

    private final WallpaperService wallpaperService;
    private final FallbackCatalog fallbackCatalog;
    private final ExecutorService executor;

    public CollectionService(
            WallpaperService wallpaperService,
            FallbackCatalog fallbackCatalog,
            @Qualifier("wallpaperExecutor") ExecutorService executor) {
        this.wallpaperService = wallpaperService;
        this.fallbackCatalog = fallbackCatalog;
        this.executor = executor;
    }

    @Cacheable(cacheNames = CacheConfig.COLLECTIONS, key = "'all'")
    public List<CollectionDto> getCollections() {
        List<CompletableFuture<CollectionDto>> futures = SPECS.stream()
                .map(spec -> CompletableFuture.supplyAsync(() -> build(spec), executor))
                .toList();
        return futures.stream().map(CompletableFuture::join).toList();
    }

    private CollectionDto build(Spec spec) {
        WallpaperPage page = wallpaperService.search(spec.preset().toQuery());
        WallpaperSummary cover = page.items().isEmpty()
                ? fallbackCatalog.allSummaries().getFirst()
                : page.items().getFirst();
        return new CollectionDto(
                spec.key(),
                spec.title(),
                spec.blurb(),
                page.total(),
                cover,
                spec.preset().asMap(),
                page.fallback()
        );
    }

    private record Spec(String key, String title, String blurb, Preset preset) {
    }

    private record Preset(String q, String category, String ratio, String res, String color, String sort, String range) {
        WallpaperQuery toQuery() {
            return WallpaperQuery.of(q, category, sort, range, res, ratio, color, 1, null);
        }

        Map<String, String> asMap() {
            Map<String, String> map = new LinkedHashMap<>();
            map.put("q", q);
            map.put("category", category);
            map.put("ratio", ratio);
            map.put("res", res);
            map.put("color", color);
            map.put("sort", sort);
            map.put("range", range);
            return map;
        }
    }
}
