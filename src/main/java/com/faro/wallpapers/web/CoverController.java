package com.faro.wallpapers.web;

import com.faro.wallpapers.model.CoverDto;
import com.faro.wallpapers.service.CoverService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/cover")
public class CoverController {

    private final CoverService coverService;

    public CoverController(CoverService coverService) {
        this.coverService = coverService;
    }

    @GetMapping
    public CoverDto cover() {
        return coverService.getCover();
    }
}
