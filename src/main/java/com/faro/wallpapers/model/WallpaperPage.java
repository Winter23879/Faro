package com.faro.wallpapers.model;

public record WallpaperPage(
        java.util.List<WallpaperSummary> items,
        int page,
        int lastPage,
        int perPage,
        int total,
        String seed,
        boolean fallback
) {
}
