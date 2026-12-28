package com.faro.wallpapers;

import com.faro.wallpapers.config.WallhavenProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.cache.annotation.EnableCaching;

@SpringBootApplication
@EnableCaching
@EnableConfigurationProperties(WallhavenProperties.class)
public class FaroApplication {

    public static void main(String[] args) {
        SpringApplication.run(FaroApplication.class, args);
    }
}
