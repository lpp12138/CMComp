package io.github.cmcomp.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.Random;
import org.junit.Test;

public class ExportBinaryTest {
    @Test
    public void roundTripBinaryWithShortProviderReads() throws IOException {
        byte[] bytes = new byte[1048583];
        new Random(109).nextBytes(bytes);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        CMCompFiles.Document.copyVerified(() -> new ByteArrayInputStream(bytes), out,
            () -> new ByteArrayInputStream(out.toByteArray()) {
                @Override public int read(byte[] b, int off, int len) {
                    return super.read(b, off, Math.min(7, len));
                }
            });
        assertArrayEquals(bytes, out.toByteArray());
    }

    @Test
    public void refusesDamagedBinaryAcrossBufferBoundaries() {
        byte[] bytes = new byte[65537];
        new Random(109).nextBytes(bytes);
        byte[] damaged = bytes.clone();
        damaged[32768] ^= 1;
        for (byte[] returned : new byte[][] {
            damaged, Arrays.copyOf(bytes, bytes.length - 1), Arrays.copyOf(bytes, bytes.length + 1)
        }) {
            assertThrows(IOException.class, () -> CMCompFiles.Document.copyVerified(
                () -> new ByteArrayInputStream(bytes), new ByteArrayOutputStream(),
                () -> new ByteArrayInputStream(returned)));
        }
    }

    @Test
    public void acceptsOnlySupportedNamesAndMatchingTypes() {
        assertTrue(ExportFile.accepts("C109-Day1-print-p1.pdf", "application/pdf"));
        assertTrue(ExportFile.accepts("C109-Day1-print-p1.png", "image/png"));
        assertTrue(ExportFile.accepts("C109-Day1-print-2pages.zip", "application/zip"));
        assertTrue(ExportFile.accepts("C109-Day1-print-p1.html", "text/html"));
        assertTrue(ExportFile.accepts("WebCatalog109-CMComp.csv", "text/csv"));
        assertFalse(ExportFile.accepts("WebCatalog109-CMComp.csv", "text/html"));
        assertFalse(ExportFile.accepts("backup.json", "application/json"));
        for (String name : new String[]{
            "a..pdf", "../a.pdf", ".pdf", "pdf", "a.pdf\n", "a.pdf.exe",
            "a\\b.pdf", "a/b.pdf", "a.PDF", "a".repeat(125) + ".pdf"
        }) {
            assertFalse(name, ExportFile.accepts(name, "application/pdf"));
        }
    }
}
