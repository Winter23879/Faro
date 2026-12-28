package com.faro.wallpapers.service;

import java.security.SecureRandom;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * A validated, canonical search request. Two equivalent sets of query
 * parameters always produce the same record, which makes it a safe cache key.
 */
public record WallpaperQuery(
        String q,
        String category,
        String ratio,
        String res,
        String color,
        String sort,
        String range,
        int page,
        String seed
) {

    public static final int MAX_PAGE = 50_000;
    private static final Pattern SEED_PATTERN = Pattern.compile("[a-zA-Z0-9]{6}");
    private static final Pattern WHITESPACE = Pattern.compile("\\s+");
    private static final String SEED_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private static final Map<String, String> CATEGORY_CODES = Map.of(
            "all", "111",
            "general", "100",
            "anime", "010",
            "people", "001"
    );

    private static final Map<String, String> RATIO_VALUES = Map.of(
            "landscape", "16x9,16x10,3x2,4x3,5x4",
            "ultrawide", "21x9,32x9,48x9",
            "portrait", "9x16,10x16,9x18",
            "square", "1x1"
    );

    private static final Map<String, String> RESOLUTIONS = Map.of(
            "hd", "1920x1080",
            "4k", "3840x2160",
            "5k", "5120x2880",
            "8k", "7680x4320"
    );

    private static final Map<String, String> REVERSED_DIMENSIONS = Map.of(
            "hd", "1080x1920",
            "4k", "2160x3840",
            "5k", "2880x5120",
            "8k", "4320x7680"
    );

    private static final Set<String> SORTS = Set.of(
            "toplist", "relevance", "date_added", "favorites", "views", "random"
    );

    private static final Set<String> RANGES = Set.of("1d", "3d", "1w", "1M", "3M", "6M", "1y");

    /** The 29 colours Wallhaven accepts for its colour filter, without '#'. */
    private static final Set<String> COLORS = Set.of(
            "660000", "990000", "cc0000", "cc3333", "ea4c88", "993399", "663399", "333399",
            "0066cc", "0099cc", "66cccc", "77cc33", "669900", "336600", "666600", "999900",
            "cccc33", "ffff00", "ffcc33", "ff9900", "ff6600", "cc6633", "996633", "663300",
            "000000", "999999", "cccccc", "ffffff", "424153"
    );

    public static WallpaperQuery of(
            String q, String category, String sort, String range, String res,
            String ratio, String color, Integer page, String seed) {

        String cleanQ = normalizeKeyword(q);
        String cleanCategory = valueOrDefault(category, "all").toLowerCase(Locale.ROOT);
        if (!CATEGORY_CODES.containsKey(cleanCategory)) {
            throw new BadRequestException("Category must be one of: all, general, anime, people.");
        }

        String cleanRes = valueOrDefault(res, "4k").toLowerCase(Locale.ROOT);
        if (!RESOLUTIONS.containsKey(cleanRes)) {
            throw new BadRequestException("Resolution must be one of: hd, 4k, 5k, 8k.");
        }

        String cleanRatio = valueOrDefault(ratio, "any").toLowerCase(Locale.ROOT);
        if (!cleanRatio.equals("any") && !RATIO_VALUES.containsKey(cleanRatio)) {
            throw new BadRequestException("Orientation must be one of: any, landscape, ultrawide, portrait, square.");
        }

        String cleanColor = valueOrDefault(color, "").replace("#", "").toLowerCase(Locale.ROOT);
        if (!cleanColor.isEmpty() && !COLORS.contains(cleanColor)) {
            throw new BadRequestException("That colour is not in Wallhaven's palette filter.");
        }

        String cleanSort = valueOrDefault(sort, "").toLowerCase(Locale.ROOT);
        if (cleanSort.isEmpty()) {
            cleanSort = cleanQ.isEmpty() ? "toplist" : "relevance";
        }
        if (!SORTS.contains(cleanSort)) {
            throw new BadRequestException("Sort must be one of: toplist, relevance, date_added, favorites, views, random.");
        }
        // Relevance means nothing without a keyword; treat it as "top of the month".
        if (cleanSort.equals("relevance") && cleanQ.isEmpty()) {
            cleanSort = "toplist";
        }

        String cleanRange = "";
        if (cleanSort.equals("toplist")) {
            String candidate = valueOrDefault(range, "1M");
            cleanRange = RANGES.stream()
                    .filter(r -> r.equalsIgnoreCase(candidate))
                    .findFirst()
                    .orElseThrow(() -> new BadRequestException("Time range must be one of: 1d, 3d, 1w, 1M, 3M, 6M, 1y."));
        }

        int cleanPage = page == null ? 1 : page;
        if (cleanPage < 1 || cleanPage > MAX_PAGE) {
            throw new BadRequestException("Page must be between 1 and " + MAX_PAGE + ".");
        }

        String cleanSeed = "";
        if (cleanSort.equals("random")) {
            if (seed != null && SEED_PATTERN.matcher(seed).matches()) {
                cleanSeed = seed.toLowerCase(Locale.ROOT);
            } else {
                cleanSeed = newSeed();
            }
        }

        return new WallpaperQuery(cleanQ, cleanCategory, cleanRatio, cleanRes, cleanColor,
                cleanSort, cleanRange, cleanPage, cleanSeed);
    }

    private static String normalizeKeyword(String q) {
        if (q == null) {
            return "";
        }
        String cleaned = WHITESPACE.matcher(q.trim()).replaceAll(" ");
        if (cleaned.length() > 100) {
            throw new BadRequestException("Keep the search under 100 characters.");
        }
        return cleaned;
    }

    private static String valueOrDefault(String value, String fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        return value.trim();
    }

    private static String newSeed() {
        StringBuilder builder = new StringBuilder(6);
        for (int i = 0; i < 6; i++) {
            builder.append(SEED_ALPHABET.charAt(RANDOM.nextInt(SEED_ALPHABET.length())));
        }
        return builder.toString();
    }

    public String categoriesCode() {
        return CATEGORY_CODES.get(category);
    }

    /** Comma-separated Wallhaven ratio list, or null when every shape is welcome. */
    public String ratiosParam() {
        return RATIO_VALUES.get(ratio);
    }

    /** Minimum resolution for the long edge, flipped for portrait monitors. */
    public String atLeast() {
        return ratio.equals("portrait") ? REVERSED_DIMENSIONS.get(res) : RESOLUTIONS.get(res);
    }

    public boolean isRandom() {
        return sort.equals("random");
    }
}
