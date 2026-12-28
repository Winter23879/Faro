package com.faro.wallpapers.config;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class AsyncConfig {

    /** Virtual threads suit this workload: mostly waiting on Wallhaven's API. */
    @Bean(name = "wallpaperExecutor", destroyMethod = "close")
    public ExecutorService wallpaperExecutor() {
        return Executors.newVirtualThreadPerTaskExecutor();
    }
}
