package com.faro.wallpapers.service;

public class WallpaperNotFoundException extends RuntimeException {
    public WallpaperNotFoundException(String id) {
        super("No wallpaper with id '" + id + "'.");
    }
}
