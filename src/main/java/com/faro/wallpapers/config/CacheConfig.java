package com.faro.wallpapers.config;

import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import java.util.List;
import org.springframework.cache.CacheManager;
import org.springframework.cache.caffeine.CaffeineCache;
import org.springframework.cache.support.SimpleCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Four small, bounded caches keep Faro comfortably inside Wallhaven's
 * 45-requests-per-minute allowance while still feeling live.
 */
@Configuration
public class CacheConfig {

    public static final String WALLPAPERS = "wallpapers";
    public static final String DETAILS = "details";
    public static final String COLLECTIONS = "collections";
    public static final String COVER = "cover";

    @Bean
    public CacheManager cacheManager() {
        SimpleCacheManager manager = new SimpleCacheManager();
        manager.setCaches(List.of(
                cache(WALLPAPERS, Duration.ofMinutes(10), 800),
                cache(DETAILS, Duration.ofHours(6), 1_500),
                cache(COLLECTIONS, Duration.ofHours(12), 4),
                cache(COVER, Duration.ofHours(6), 4)
        ));
        return manager;
    }

    private CaffeineCache cache(String name, Duration ttl, long maxSize) {
        return new CaffeineCache(name, Caffeine.newBuilder()
                .expireAfterWrite(ttl)
                .maximumSize(maxSize)
                .recordStats()
                .build());
    }
}
