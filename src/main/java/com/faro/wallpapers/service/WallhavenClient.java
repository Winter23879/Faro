package com.faro.wallpapers.service;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.faro.wallpapers.config.WallhavenProperties;
import com.faro.wallpapers.model.WallpaperDetail;
import com.faro.wallpapers.model.WallpaperPage;
import com.faro.wallpapers.model.WallpaperSummary;
import com.faro.wallpapers.model.WallpaperTag;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * Thin, defensive wrapper around the Wallhaven v1 API.
 * Everything that leaves this class is already in Faro's own vocabulary.
 */
@Component
public class WallhavenClient {

    private static final Logger log = LoggerFactory.getLogger(WallhavenClient.class);

    private final RestClient restClient;
    private final HttpClient downloadClient;
    private final WallhavenProperties properties;

    public WallhavenClient(RestClient wallhavenRestClient, WallhavenProperties properties) {
        this.restClient = wallhavenRestClient;
        this.properties = properties;
        this.downloadClient = HttpClient.newBuilder()
                .connectTimeout(properties.connectTimeout())
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    public WallpaperPage search(WallpaperQuery query) {
        URI uri = searchUri(query);
        try {
            SearchEnvelope envelope = restClient.get()
                    .uri(uri)
                    .retrieve()
                    .body(SearchEnvelope.class);

            if (envelope == null || envelope.data() == null || envelope.meta() == null) {
                throw new UpstreamException("Wallhaven sent an empty search response.");
            }

            List<WallpaperSummary> items = envelope.data().stream()
                    .map(this::toSummary)
                    .toList();
            Meta meta = envelope.meta();
            return new WallpaperPage(
                    items,
                    meta.currentPage(),
                    meta.lastPage(),
                    meta.perPage(),
                    meta.total(),
                    blankToNull(meta.seed()),
                    false
            );
        } catch (HttpStatusCodeException e) {
            throw new UpstreamException("Wallhaven search returned HTTP " + e.getStatusCode().value() + ".", e);
        } catch (ResourceAccessException e) {
            throw new UpstreamException("Wallhaven search timed out.", e);
        } catch (RestClientException e) {
            throw new UpstreamException("Wallhaven search could not be read.", e);
        }
    }

    public WallpaperDetail detail(String id) {
        URI uri = UriComponentsBuilder.fromUriString(baseUrl())
                .path("/w/{id}")
                .queryParamIfPresent("apikey", apiKey())
                .buildAndExpand(id)
                .encode()
                .toUri();
        try {
            DetailEnvelope envelope = restClient.get()
                    .uri(uri)
                    .retrieve()
                    .body(DetailEnvelope.class);
            if (envelope == null || envelope.data() == null) {
                throw new UpstreamException("Wallhaven sent an empty wallpaper response.");
            }
            WallItem item = envelope.data();
            List<WallpaperTag> tags = item.tags() == null ? List.of() : item.tags().stream()
                    .map(tag -> new WallpaperTag(tag.name(), tag.category()))
                    .toList();
            String uploader = item.uploader() == null ? null : blankToNull(item.uploader().username());
            return new WallpaperDetail(toSummary(item), tags, uploader, null, blankToNull(item.source()), false);
        } catch (HttpStatusCodeException e) {
            if (e.getStatusCode().value() == HttpStatus.NOT_FOUND.value()) {
                throw new WallpaperNotFoundException(id);
            }
            throw new UpstreamException("Wallhaven detail returned HTTP " + e.getStatusCode().value() + ".", e);
        } catch (ResourceAccessException e) {
            throw new UpstreamException("Wallhaven detail timed out.", e);
        } catch (RestClientException e) {
            throw new UpstreamException("Wallhaven detail could not be read.", e);
        }
    }

    /**
     * Opens the original file on Wallhaven's CDN. Only https URLs on
     * w.wallhaven.cc are accepted, even though the URL came from the API.
     */
    public HttpResponse<InputStream> openOriginal(String imageUrl) {
        URI uri;
        try {
            uri = URI.create(imageUrl);
        } catch (IllegalArgumentException e) {
            throw new UpstreamException("Wallhaven returned an invalid image URL.", e);
        }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || !"w.wallhaven.cc".equalsIgnoreCase(uri.getHost())) {
            throw new UpstreamException("Refused to fetch an image from an unexpected host.");
        }

        HttpRequest request = HttpRequest.newBuilder(uri)
                .timeout(properties.downloadTimeout())
                .header("User-Agent", properties.userAgent())
                .GET()
                .build();
        try {
            HttpResponse<InputStream> response = downloadClient.send(request, HttpResponse.BodyHandlers.ofInputStream());
            if (response.statusCode() != HttpStatus.OK.value()) {
                try (InputStream ignored = response.body()) {
                    log.warn("Wallhaven image host answered HTTP {} for {}", response.statusCode(), uri.getPath());
                }
                throw new UpstreamException("The image host answered HTTP " + response.statusCode() + ".");
            }
            return response;
        } catch (IOException e) {
            throw new UpstreamException("Could not reach the Wallhaven image host.", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new UpstreamException("Download was interrupted.", e);
        }
    }

    private URI searchUri(WallpaperQuery query) {
        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(baseUrl())
                .path("/search")
                .queryParam("categories", query.categoriesCode())
                .queryParam("purity", "100")
                .queryParam("sorting", query.sort())
                .queryParam("order", "desc")
                .queryParam("atleast", query.atLeast())
                .queryParam("page", query.page());

        if (!query.q().isEmpty()) {
            builder.queryParam("q", query.q());
        }
        if (query.ratiosParam() != null) {
            builder.queryParam("ratios", query.ratiosParam());
        }
        if (!query.color().isEmpty()) {
            builder.queryParam("colors", query.color());
        }
        if ("toplist".equals(query.sort())) {
            builder.queryParam("topRange", query.range());
        }
        if (query.isRandom() && !query.seed().isEmpty()) {
            builder.queryParam("seed", query.seed());
        }
        String key = properties.apiKey();
        if (key != null && !key.isBlank()) {
            builder.queryParam("apikey", key.trim());
        }
        return builder.encode().build().toUri();
    }

    private WallpaperSummary toSummary(WallItem item) {
        int width = item.dimensionX();
        int height = item.dimensionY();
        String ratio = blankToNull(item.ratio());
        if (ratio == null && height > 0) {
            ratio = String.format(Locale.ROOT, "%.2f", width / (double) height);
        }
        List<String> colors = item.colors() == null ? List.of() : List.copyOf(item.colors());
        String thumb = item.thumbs() == null ? null : blankToNull(item.thumbs().large());
        if (thumb == null) {
            thumb = item.path();
        }
        String pageUrl = blankToNull(item.url());
        if (pageUrl == null) {
            pageUrl = "https://wallhaven.cc/w/" + item.id();
        }

        return new WallpaperSummary(
                item.id(),
                null,
                item.resolution(),
                width,
                height,
                ratio,
                item.category(),
                colors,
                item.views(),
                item.favorites(),
                item.fileSize(),
                item.fileType(),
                item.createdAt(),
                thumb,
                item.path(),
                pageUrl,
                "wallhaven"
        );
    }

    private String baseUrl() {
        String base = properties.baseUrl();
        return base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
    }

    private java.util.Optional<String> apiKey() {
        String key = properties.apiKey();
        return key == null || key.isBlank() ? java.util.Optional.empty() : java.util.Optional.of(key.trim());
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record SearchEnvelope(List<WallItem> data, Meta meta) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record DetailEnvelope(WallItem data) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Meta(
            @JsonProperty("current_page") int currentPage,
            @JsonProperty("last_page") int lastPage,
            @JsonProperty("per_page") int perPage,
            int total,
            String seed
    ) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record WallItem(
            String id,
            String url,
            String source,
            String category,
            @JsonProperty("dimension_x") int dimensionX,
            @JsonProperty("dimension_y") int dimensionY,
            String resolution,
            String ratio,
            @JsonProperty("file_size") long fileSize,
            @JsonProperty("file_type") String fileType,
            @JsonProperty("created_at") String createdAt,
            int views,
            int favorites,
            List<String> colors,
            String path,
            Thumbs thumbs,
            List<Tag> tags,
            Uploader uploader
    ) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Thumbs(String large, String original, String small) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Tag(String name, String category) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Uploader(String username) {
    }
}
