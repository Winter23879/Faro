package com.faro.wallpapers.model;

import java.util.List;

public record CoverDto(
        WallpaperSummary piece,
        List<String> tags,
        boolean fallback
) {
}
