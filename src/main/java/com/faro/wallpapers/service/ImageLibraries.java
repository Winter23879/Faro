package com.faro.wallpapers.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.faro.wallpapers.config.WallhavenProperties;
import com.faro.wallpapers.model.*;
import com.github.benmanes.caffeine.cache.*;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.util.UriComponentsBuilder;

@Service
public class ImageLibraries {
    private static final int SIZE = 24;
    private static final String COMMONS = "https://commons.wikimedia.org/w/api.php";
    private static final String NASA = "https://images-api.nasa.gov/search";
    private static final String BING = "https://www.bing.com";
    private static final Set<String> HOSTS = Set.of("images-assets.nasa.gov", "upload.wikimedia.org", "www.bing.com");
    private static final Pattern BING_KEY = Pattern.compile("OHR\\.[a-zA-Z0-9_~-]+");
    private static final Set<String> TOPICS = Set.of("mountains","landscapes","waterfalls","lakes","forests",
            "beaches","sunsets","sunrises","clouds","bridges","volcanoes","islands","skylines","castles");
    private final Cache<String,List<String>> categories = Caffeine.newBuilder().maximumSize(20)
            .expireAfterWrite(Duration.ofHours(12)).build();
    private final RestClient client;
    private final HttpClient files;
    private final WallhavenProperties settings;
    private record Search(String source, String term, int page) {}
    private final Cache<Search,WallpaperPage> pages = Caffeine.newBuilder().maximumSize(250)
            .expireAfterWrite(Duration.ofMinutes(30)).build();
    private final Cache<String,WallpaperDetail> details = Caffeine.newBuilder().maximumSize(7000)
            .expireAfterWrite(Duration.ofHours(6)).build();

    public ImageLibraries(RestClient client, WallhavenProperties settings) {
        this.client = client;
        this.settings = settings;
        this.files = HttpClient.newBuilder().connectTimeout(settings.connectTimeout()).build();
    }

    public boolean handles(String id) {
        return id.startsWith("nasa-") || id.startsWith("commons-") || id.startsWith("bing-");
    }

    public WallpaperPage search(String source, String q, int page) {
        return pages.get(new Search(source,q,page), key -> switch (source) {
            case "nasa" -> nasa(q.isBlank() ? "nebula" : q, page, null);
            case "commons" -> commons(q.isBlank() ? "mountains" : q, page, null);
            case "bing" -> bing();
            default -> throw new BadRequestException("Unknown image library.");
        });
    }

    public WallpaperDetail detail(String id) {
        WallpaperDetail cached = details.getIfPresent(id);
        if (cached != null) return cached;
        if (id.matches("nasa-[\\w.-]{1,120}")) nasa("",1,id.substring(5));
        else if (id.matches("commons-\\d{1,12}")) commons("",1,id.substring(8));
        else if (id.startsWith("bing-") && BING_KEY.matcher(id.substring(5)).matches()) {
            search("bing","",1);
            if (details.getIfPresent(id) == null) {
                String url = BING + "/th?id=" + id.substring(5);
                add(id,"Bing Wallpaper",1920,1080,0,url+"_640x360.jpg",url+"_1920x1080.jpg",
                        url+"_1920x1080.jpg","Bing Wallpaper","");
            }
        }
        return Optional.ofNullable(details.getIfPresent(id)).orElseThrow(() -> new WallpaperNotFoundException(id));
    }

    private JsonNode get(UriComponentsBuilder uri) {
        try {
            JsonNode data = client.get().uri(uri.build().encode().toUri()).retrieve().body(JsonNode.class);
            if (data != null && !data.has("error")) return data;
        } catch (RestClientException e) {
            throw new UpstreamException("Image library unavailable.", e);
        }
        throw new UpstreamException("Invalid image library response.");
    }

    private WallpaperSummary add(String id, String title, int w, int h, long bytes, String thumb,
                                 String original, String page, String credit, String date) {
        var piece = new WallpaperSummary(id,title,w+"x"+h,w,h,null,"general",List.of(),0,0,bytes,
                original.toLowerCase(Locale.ROOT).endsWith(".png") ? "image/png" : "image/jpeg",
                date,thumb,original,page,id.substring(0,id.indexOf('-')));
        details.put(id,new WallpaperDetail(piece,List.of(),credit,null,null,false));
        return piece;
    }

    private WallpaperPage page(List<WallpaperSummary> items, int number, int total, int maxPages) {
        return new WallpaperPage(items,number,Math.min(maxPages,Math.max(1,(total+SIZE-1)/SIZE)),
                SIZE,total,null,false);
    }

    private WallpaperPage nasa(String q, int number, String id) {
        var uri = UriComponentsBuilder.fromUriString(NASA).queryParam("media_type","image")
                .queryParam("page_size",SIZE).queryParam("page",number);
        if (id == null) uri.queryParam("q",q);
        else uri.queryParam("nasa_id",id);
        var data = get(uri).path("collection");
        List<WallpaperSummary> items = new ArrayList<>();
        for (var entry : data.path("items")) {
            var meta = entry.path("data").path(0);
            String key = meta.path("nasa_id").asText();
            if (!key.matches("[\\w.-]{1,120}")) continue;
            JsonNode best = null;
            String thumb = "";
            for (var file : entry.path("links")) {
                String href = file.path("href").asText();
                if (!href.toLowerCase(Locale.ROOT).matches("https://images-assets\\.nasa\\.gov/.*\\.(jpe?g|png)")) continue;
                if (href.contains("~small.") || thumb.isEmpty()) thumb = href;
                if (best == null || file.path("width").asInt() > best.path("width").asInt()) best = file;
            }
            if (best == null || best.path("height").asInt() <= 0) continue;
            items.add(add("nasa-"+key,meta.path("title").asText(key),best.path("width").asInt(),
                    best.path("height").asInt(),best.path("size").asLong(),thumb,best.path("href").asText(),
                    "https://images.nasa.gov/details/"+key,meta.path("secondary_creator").asText("NASA / "+meta.path("center").asText()),
                    meta.path("date_created").asText()));
        }
        return page(items,number,data.path("metadata").path("total_hits").asInt(),Math.max(number,10000/SIZE));
    }

    private WallpaperPage commons(String q, int number, String id) {
        var uri = UriComponentsBuilder.fromUriString(COMMONS).queryParam("action","query")
                .queryParam("format","json").queryParam("formatversion",2).queryParam("prop","imageinfo")
                .queryParam("iiprop","url|size|extmetadata").queryParam("iiurlwidth",500)
                .queryParam("iiextmetadatafilter","Artist|LicenseShortName");
        int total = 1;
        if (id == null) {
            if (!TOPICS.contains(q)) throw new BadRequestException("Choose a Commons topic.");
            List<String> ids = categories.get(q, topic -> {
                var members = get(UriComponentsBuilder.fromUriString(COMMONS).queryParam("action","query")
                        .queryParam("format","json").queryParam("list","categorymembers")
                        .queryParam("cmtype","file").queryParam("cmlimit",500)
                        .queryParam("cmtitle","Category:Featured pictures of "+topic));
                List<String> result = new ArrayList<>();
                for (var member : members.path("query").path("categorymembers")) {
                    if (member.path("title").asText().matches("(?i).*\\.jpe?g$")) result.add(member.path("pageid").asText());
                }
                return result;
            });
            total = ids.size();
            int start = (number-1)*SIZE;
            if (start >= total) return page(List.of(),number,total,500);
            uri.queryParam("pageids",String.join("|",ids.subList(start,Math.min(total,start+SIZE))));
        } else uri.queryParam("pageids",id);
        var data = get(uri).path("query");
        List<WallpaperSummary> items = new ArrayList<>();
        for (var entry : data.path("pages")) {
            var info = entry.path("imageinfo").path(0);
            String original = info.path("url").asText("");
            if (!original.startsWith("https://upload.wikimedia.org/") || !info.has("thumburl")) continue;
            var meta = info.path("extmetadata");
            String artist = meta.path("Artist").path("value").asText("See file page").replaceAll("<[^>]*>","")
                    .replace("&amp;","&").replaceAll("\\s+"," ").trim();
            String name = entry.path("title").asText().replaceFirst("^File:","").replaceFirst("(?i)\\.jpe?g$","");
            items.add(add("commons-"+entry.path("pageid").asText(),name,info.path("width").asInt(),
                    info.path("height").asInt(),info.path("size").asLong(),info.path("thumburl").asText(),
                    original,info.path("descriptionurl").asText(),artist+" · "+meta.path("LicenseShortName").path("value").asText("See licence"),""));
        }
        return page(items,number,total,500);
    }

    private WallpaperPage bing() {
        var data = get(UriComponentsBuilder.fromUriString(BING+"/HPImageArchive.aspx")
                .queryParam("format","js").queryParam("idx",0).queryParam("n",8).queryParam("mkt","en-US"));
        List<WallpaperSummary> items = new ArrayList<>();
        for (var item : data.path("images")) {
            String key = item.path("urlbase").asText().replace("/th?id=","");
            if (!item.path("wp").asBoolean() || !BING_KEY.matcher(key).matches()) continue;
            String url = BING+"/th?id="+key;
            items.add(add("bing-"+key,item.path("title").asText(),1920,1080,0,url+"_640x360.jpg",
                    url+"_1920x1080.jpg",item.path("copyrightlink").asText(),item.path("copyright").asText(),""));
        }
        return page(items,1,items.size(),1);
    }

    public DownloadPayload download(String id) {
        var piece = detail(id).piece();
        URI uri = URI.create(piece.previewUrl());
        if (!"https".equals(uri.getScheme()) || !HOSTS.contains(uri.getHost()) || uri.getPort()!=-1)
            throw new UpstreamException("Unrecognised file host.");
        var request = HttpRequest.newBuilder(uri).header("User-Agent",settings.userAgent())
                .timeout(settings.downloadTimeout()).build();
        try {
            var response = files.send(request,HttpResponse.BodyHandlers.ofInputStream());
            String type = response.headers().firstValue("Content-Type").orElse("").split(";")[0];
            if (response.statusCode()!=200 || !Set.of("image/jpeg","image/png").contains(type)) {
                response.body().close();
                throw new UpstreamException("Image not available.");
            }
            Long length = response.headers().firstValueAsLong("Content-Length").stream().boxed().findFirst().orElse(null);
            return new DownloadPayload(response.body(),type,"kurono-"+id+(type.equals("image/png")?".png":".jpg"),length);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new UpstreamException("Download interrupted.",e);
        } catch (IOException e) {
            throw new UpstreamException("Download failed.",e);
        }
    }
}
