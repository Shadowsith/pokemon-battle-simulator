package com.pkm.battlesim.multiplayer;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * Path and range rules of the static file delivery, without a device (docs/
 * local-webserver-concept.md, 4.4).
 */
public class StaticFilesTest {

    @Test
    public void safeRelPath_acceptsOnlyPathsInsideTheWebRoot() {
        assertEquals("index.html", StaticFiles.safeRelPath("/"));
        assertEquals("assets/i18n/de.json", StaticFiles.safeRelPath("/assets/i18n/de.json"));
        assertNull("absolute escape", StaticFiles.safeRelPath("/../secret"));
        assertNull("traversal", StaticFiles.safeRelPath("/assets/../../private"));
        assertNull("encoded NUL is caught by the caller, raw refused", StaticFiles.safeRelPath("/a\0b"));
        assertNull("relative path", StaticFiles.safeRelPath("assets/x.js"));
        assertNull("double slashes", StaticFiles.safeRelPath("/assets//x.js"));
        assertNull("dot segments", StaticFiles.safeRelPath("/assets/./x.js"));
    }

    @Test
    public void parseRange_followsRfc7233() {
        assertNull("no header", StaticFiles.parseRange(null));
        assertNull("malformed", StaticFiles.parseRange("bytes=1-2-3"));
        assertNull("empty range", StaticFiles.parseRange("bytes=-"));
        assertNull("empty suffix", StaticFiles.parseRange("bytes=-0"));

        assertArrayEquals(new long[]{0, 9}, StaticFiles.parseRange("bytes=0-9"));
        assertArrayEquals(new long[]{10, -1}, StaticFiles.parseRange("bytes=10-"));
        assertArrayEquals(new long[]{-500, -1}, StaticFiles.parseRange("bytes=-500"));
    }

    @Test
    public void metaTag_isTheOneTheWebHostContextLooksFor() {
        // The JS side (web-host.ts) queries meta[name="pbsim-web-host"].
        assertTrue(StaticFiles.META_TAG.contains("pbsim-web-host"));
    }
}
