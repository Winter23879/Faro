package com.faro.wallpapers.model;

public record ApiError(
        int status,
        String code,
        String message
) {
}
