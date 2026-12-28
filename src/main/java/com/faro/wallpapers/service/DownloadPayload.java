package com.faro.wallpapers.service;

import java.io.InputStream;

public record DownloadPayload(
        InputStream stream,
        String contentType,
        String filename,
        Long contentLength
) {
}
