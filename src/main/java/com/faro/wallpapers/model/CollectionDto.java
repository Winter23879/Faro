package com.faro.wallpapers.model;

import java.util.Map;

public record CollectionDto(
        String key,
        String title,
        String blurb,
        int count,
        WallpaperSummary cover,
        Map<String, String> preset,
        boolean fallback
) {
}
