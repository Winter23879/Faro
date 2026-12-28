package com.faro.wallpapers.service;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.faro.wallpapers.model.WallpaperDetail;
import com.faro.wallpapers.model.WallpaperPage;
import com.faro.wallpapers.model.WallpaperSummary;
import com.faro.wallpapers.model.WallpaperTag;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * The twelve wallpapers from the original college gallery, re-encoded and
 * kept as a local reserve. If Wallhaven is down (or rate-limits us), Faro
 * still opens with a full, working page instead of an error screen.
 */
@Component
public class FallbackCatalog {

    private static final Pattern LOCAL_ID = Pattern.compile("local-\\d{2}");
    private final List<Entry> entries;

    public FallbackCatalog(ObjectMapper objectMapper) {
        try (InputStream in = new ClassPathResource("static/fallback/catalog.json").getInputStream()) {
            CatalogFile file = objectMapper.readValue(in, CatalogFile.class);
            this.entries = file.items() == null ? List.of() : List.copyOf(file.items());
        } catch (IOException e) {
            throw new IllegalStateException("Could not load the local fallback catalogue.", e);
        }
        if (entries.isEmpty()) {
            throw new IllegalStateException("The local fallback catalogue is empty.");
        }
    }

    public boolean isLocalId(String id) {
        return id != null && LOCAL_ID.matcher(id).matches() && entries.stream().anyMatch(e -> e.id().equals(id));
    }

    public WallpaperDetail detail(String id) {
        Entry entry = entries.stream()
                .filter(e -> e.id().equals(id))
                .findFirst()
                .orElseThrow(() -> new WallpaperNotFoundException(id));
        List<WallpaperTag> tags = entry.tags() == null ? List.of() : entry.tags().stream()
                .map(tag -> new WallpaperTag(tag, "Reserve shelf"))
                .toList();
        return new WallpaperDetail(toSummary(entry), tags, null, null, null, true);
    }

    public WallpaperPage search(WallpaperQuery query) {
        Comparator<Entry> byLikes = Comparator.comparingInt(Entry::favorites).reversed();
        String keyword = query.q().toLowerCase(Locale.ROOT);
        List<String> terms = Arrays.stream(keyword.split("\\s+"))
                .filter(token -> !token.isBlank())
                .filter(token -> !token.startsWith("-") && !token.startsWith("@") && !token.contains(":"))
                .map(token -> token.replace("+", ""))
                .filter(token -> !token.isBlank())
                .toList();

        List<Entry> matches = entries.stream()
                .filter(entry -> query.category().equals("all") || entry.category().equals(query.category()))
                .filter(entry -> terms.isEmpty() || matchesTerms(entry, terms))
                .sorted(byLikes)
                .toList();

        // A narrow live filter should never leave a dead page when the network is down.
        if (matches.isEmpty()) {
            matches = entries.stream().sorted(byLikes).toList();
        }

        List<WallpaperSummary> items = query.page() == 1
                ? matches.stream().map(this::toSummary).toList()
                : List.of();
        return new WallpaperPage(items, 1, 1, entries.size(), matches.size(), null, true);
    }

    public List<WallpaperSummary> allSummaries() {
        return entries.stream()
                .sorted(Comparator.comparingInt(Entry::favorites).reversed())
                .map(this::toSummary)
                .toList();
    }

    public Optional<DownloadPayload> openDownload(String id) {
        return entries.stream()
                .filter(entry -> entry.id().equals(id))
                .findFirst()
                .map(entry -> {
                    ClassPathResource resource = new ClassPathResource("static/fallback/full/" + entry.id() + ".jpg");
                    try {
                        return new DownloadPayload(
                                resource.getInputStream(),
                                "image/jpeg",
                                "kurono-" + entry.id() + "-" + entry.width() + "x" + entry.height() + ".jpg",
                                entry.fileSize()
                        );
                    } catch (IOException e) {
                        throw new UpstreamException("The local reserve image could not be opened.", e);
                    }
                });
    }

    private boolean matchesTerms(Entry entry, List<String> terms) {
        String haystack = (entry.title() + " " + String.join(" ", entry.tags() == null ? List.of() : entry.tags()))
                .toLowerCase(Locale.ROOT);
        return terms.stream().anyMatch(haystack::contains);
    }

    private WallpaperSummary toSummary(Entry entry) {
        String ratio = entry.height() > 0
                ? String.format(Locale.ROOT, "%.2f", entry.width() / (double) entry.height())
                : "1.78";
        return new WallpaperSummary(
                entry.id(),
                entry.title(),
                entry.width() + "x" + entry.height(),
                entry.width(),
                entry.height(),
                ratio,
                entry.category(),
                entry.colors() == null ? List.of() : List.copyOf(entry.colors()),
                entry.views(),
                entry.favorites(),
                entry.fileSize(),
                entry.fileType() == null ? "image/jpeg" : entry.fileType(),
                entry.createdAt(),
                "/fallback/thumbs/" + entry.id() + ".jpg",
                "/fallback/full/" + entry.id() + ".jpg",
                null,
                "local"
        );
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record CatalogFile(List<Entry> items) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Entry(
            String id,
            String title,
            String category,
            int width,
            int height,
            List<String> colors,
            int views,
            int favorites,
            long fileSize,
            String fileType,
            String createdAt,
            List<String> tags
    ) {
    }
}
