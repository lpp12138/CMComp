package io.github.cmcomp.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.Test;

public class CMCompFilesTest {
    @Test
    public void readsBackEntireUtf8DocumentAfterClosing() throws IOException {
        Path file = Files.createTempFile("cmcomp", ".json");
        try {
            String text = "{\"内容\":\"" + "東京🌈".repeat(3000) + "\"}";
            CMCompFiles.Document.writeVerified(text, Files.newOutputStream(file), () -> Files.newInputStream(file));
            assertArrayEquals(text.getBytes(StandardCharsets.UTF_8), Files.readAllBytes(file));
        } finally {
            Files.deleteIfExists(file);
        }
    }

    @Test
    public void rejectsShortCorruptOrLongReadback() {
        for (String returned : new String[]{"ab", "abd", "abcd"}) {
            assertThrows(IOException.class, () -> CMCompFiles.Document.writeVerified(
                "abc", new ByteArrayOutputStream(), () -> new ByteArrayInputStream(returned.getBytes(StandardCharsets.UTF_8))));
        }
    }

    @Test
    public void rejectsMissingStreamsAndCloseFailure() {
        assertThrows(IOException.class, () -> CMCompFiles.Document.writeVerified("a", null, () -> null));
        assertThrows(IOException.class, () -> CMCompFiles.Document.writeVerified("a", new ByteArrayOutputStream(), () -> null));
        ByteArrayOutputStream failed = new ByteArrayOutputStream() {
            @Override public void close() throws IOException { throw new IOException("full"); }
        };
        IOException error = assertThrows(IOException.class, () ->
            CMCompFiles.Document.writeVerified("a", failed, () -> new ByteArrayInputStream(new byte[]{97})));
        assertTrue(error.getMessage().contains("full"));
    }
}
