package com.pkm.battlesim.multiplayer;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * The web server's persistent access token (docs/local-webserver-concept.md,
 * 7): created once per installation, the first time the web server opens,
 * then read back from its file on every later start.
 */
final class WebToken {
    private WebToken() {}

    /** The stored token, or a fresh one written to {@code file}; in memory only if writing fails. */
    static String loadOrCreate(File file) {
        String stored = read(file);
        if (stored != null && stored.matches("[0-9a-f]{32}")) return stored;
        String token = WebHost.newToken();
        File dir = file.getParentFile();
        if (dir != null && !dir.isDirectory()) dir.mkdirs();
        try (OutputStream out = new FileOutputStream(file)) {
            out.write(token.getBytes(StandardCharsets.US_ASCII));
        } catch (IOException ignored) {
            // not stored: this start still works, the next one creates a new token
        }
        return token;
    }

    private static String read(File file) {
        if (!file.isFile() || file.length() > 256) return null;
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[(int) file.length()];
            int read = 0;
            while (read < buf.length) {
                int got = in.read(buf, read, buf.length - read);
                if (got < 0) break;
                read += got;
            }
            return new String(buf, 0, read, StandardCharsets.US_ASCII).trim();
        } catch (IOException e) {
            return null;
        }
    }
}
