package com.faro.wallpapers.model;

import java.util.List;

public record WallpaperDetail(
        WallpaperSummary piece,
        List<WallpaperTag> tags,
        String uploader,
        String uploaderUrl,
        String sourceUrl,
        boolean fallback
) {
}
