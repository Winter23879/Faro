package com.faro.wallpapers.model;

import java.util.List;

/**
 * The one shape the browser sees for a wallpaper, whether it came from
 * Wallhaven or from the local reserve shelf.
 */
public record WallpaperSummary(
        String id,
        String title,
        String resolution,
        int width,
        int height,
        String ratio,
        String category,
        List<String> colors,
        int views,
        int favorites,
        long fileSize,
        String fileType,
        String createdAt,
        String thumbUrl,
        String previewUrl,
        String pageUrl,
        String source
) {
}
