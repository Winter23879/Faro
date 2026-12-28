package com.faro.wallpapers;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.faro.wallpapers.config.WallhavenProperties;
import com.faro.wallpapers.service.*;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class ImageLibrariesTest {
    private final RestClient.Builder builder = RestClient.builder();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    private final ImageLibraries libraries = new ImageLibraries(builder.build(),
            new WallhavenProperties("", "", Duration.ofSeconds(2), Duration.ofSeconds(3), Duration.ofSeconds(5), "Faro"));

    private void respond(String host, String body) {
        server.expect(req -> assertEquals(host, req.getURI().getHost()))
                .andRespond(withSuccess(body,MediaType.APPLICATION_JSON));
    }

    @Test void largeCatalogAndPortraitResolution() {
        var query = WallpaperQuery.of("", "all", "favorites", null, "HD", "portrait", null, 16381, null);
        assertEquals("1080x1920",query.atLeast());
        assertEquals(16381,query.page());
        assertThrows(BadRequestException.class, () -> WallpaperQuery.of("",null,null,null,null,null,null,0,null));
    }

    @Test void commonsUsesCategoryAndKeepsCredit() {
        respond("commons.wikimedia.org","""
                {"query":{"categorymembers":[{"title":"File:Lake.jpg","pageid":12},{"title":"File:Movie.webm","pageid":15}]}}
                """);
        respond("commons.wikimedia.org","""
                {"query":{"pages":[{"pageid":12,"title":"File:Lake.jpg","imageinfo":[{
                "url":"https://upload.wikimedia.org/lake.jpg","thumburl":"https://thumb.wikimedia.org/lake.jpg",
                "width":4000,"height":2500,"extmetadata":{"Artist":{"value":"<b>Sam</b>"},"LicenseShortName":{"value":"CC BY"}}}]}]}}
                """);
        var page = libraries.search("commons","lakes",1);
        assertEquals(1,page.total());
        assertEquals("Lake",page.items().getFirst().title());
        assertEquals("Sam · CC BY",libraries.detail("commons-12").uploader());
        assertSame(page,libraries.search("commons","lakes",1));
        server.verify();
    }

    @Test void nasaChoosesLargestBrowserImage() {
        respond("images-api.nasa.gov","""
                {"collection":{"metadata":{"total_hits":25},"items":[{"data":[{"nasa_id":"A1","title":"Star"}],"links":[
                {"href":"https://images-assets.nasa.gov/a~small.jpg","width":640,"height":320},
                {"href":"https://images-assets.nasa.gov/a~orig.jpg","width":4000,"height":2000},
                {"href":"https://images-assets.nasa.gov/a~orig.tif","width":5000,"height":2500}]}]}}
                """);
        var page = libraries.search("nasa","star",1);
        assertEquals(2,page.lastPage());
        assertEquals("4000x2000",page.items().getFirst().resolution());
        assertTrue(libraries.detail("nasa-A1").piece().thumbUrl().endsWith("small.jpg"));
        server.verify();
    }

    @Test void bingOnlyIncludesWallpaperEntries() {
        respond("www.bing.com","""
                {"images":[{"wp":true,"urlbase":"/th?id=OHR.Mountain_US1","title":"Mountain"},
                {"wp":false,"urlbase":"/th?id=OHR.Skip_US1"}]}
                """);
        var page = libraries.search("bing","",1);
        assertEquals(1,page.items().size());
        assertEquals("bing-OHR.Mountain_US1",page.items().getFirst().id());
        server.verify();
    }

    @Test void rejectsUnknownSourcesAndTopics() {
        assertThrows(BadRequestException.class, () -> libraries.search("unknown","",1));
        assertThrows(BadRequestException.class, () -> libraries.search("commons","unknown",1));
    }

    @Test void reserveFilesMatchCatalog() throws Exception {
        var reserve = new FallbackCatalog(new ObjectMapper());
        assertEquals(12,reserve.allSummaries().size());
        for (var piece : reserve.allSummaries()) {
            try (var stream = reserve.openDownload(piece.id()).orElseThrow().stream()) {
                assertEquals(piece.fileSize(),stream.readAllBytes().length);
            }
        }
    }
}
