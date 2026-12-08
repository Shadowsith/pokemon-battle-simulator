package com.pkm.battlesim.multiplayer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Test;

/** The web server token stays the same for one installation (concept 7). */
public class WebTokenTest {

    @Test
    public void loadOrCreate_createsOnceThenReadsBack() throws Exception {
        File dir = Files.createTempDirectory("pbsim-token").toFile();
        File file = new File(dir, "web-server-token");
        String first = WebToken.loadOrCreate(file);
        assertTrue(first.matches("[0-9a-f]{32}"));
        assertEquals("a restart keeps the token", first, WebToken.loadOrCreate(file));
    }

    @Test
    public void loadOrCreate_replacesACorruptFile() throws Exception {
        File dir = Files.createTempDirectory("pbsim-token").toFile();
        File file = new File(dir, "web-server-token");
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write("kaputt".getBytes(StandardCharsets.US_ASCII));
        }
        String token = WebToken.loadOrCreate(file);
        assertTrue(token.matches("[0-9a-f]{32}"));
        assertNotEquals("kaputt", token);
        assertEquals(token, WebToken.loadOrCreate(file));
    }
}
