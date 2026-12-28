package com.faro.wallpapers.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

@ConfigurationProperties(prefix = "faro.wallhaven")
public record WallhavenProperties(
        @DefaultValue("https://wallhaven.cc/api/v1") String baseUrl,
        @DefaultValue("") String apiKey,
        @DefaultValue("4s") Duration connectTimeout,
        @DefaultValue("12s") Duration readTimeout,
        @DefaultValue("30s") Duration downloadTimeout,
        @DefaultValue("FaroWallpaperArchive/1.0 (student portfolio project)") String userAgent
) {
}
