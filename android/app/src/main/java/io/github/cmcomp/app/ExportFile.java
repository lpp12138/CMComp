package io.github.cmcomp.app;

import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.UUID;

final class ExportFile {
    static final int CHUNK = 256 * 1024;
    private static final String ROOT = "cmcomp-exports";
    private static final long SHARE_TTL = 24 * 60 * 60 * 1000L;
    final String id = UUID.randomUUID().toString();
    final File file;
    final String type;
    final int size;
    private int written;

    static boolean accepts(String name, String type) {
        if (!name.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,126}") || name.contains("..")) return false;
        int dot = name.lastIndexOf('.');
        if (dot < 0) return false;
        switch (name.substring(dot + 1)) {
            case "pdf": return "application/pdf".equals(type);
            case "png": return "image/png".equals(type);
            case "zip": return "application/zip".equals(type);
            case "html": return "text/html".equals(type);
            case "csv": return "text/csv".equals(type);
            default: return false;
        }
    }

    ExportFile(File cache, String name, String type, int size) throws IOException {
        if (size <= 0 || !accepts(name, type)) throw new IOException("Invalid export metadata");
        this.type = type;
        this.size = size;
        File directory = new File(new File(cache, ROOT), id);
        if (!directory.mkdirs()) throw new IOException("Cannot create temporary directory");
        file = new File(directory, name);
    }

    void append(int offset, String encoded) throws IOException {
        if (offset != written || encoded.isEmpty() || encoded.length() > ((CHUNK + 2) / 3) * 4)
            throw new IOException("Invalid export chunk");
        byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
        if (bytes.length > CHUNK || bytes.length > size - written ||
            !Base64.encodeToString(bytes, Base64.NO_WRAP).equals(encoded))
            throw new IOException("Invalid export data");
        try (FileOutputStream out = new FileOutputStream(file, true)) {
            out.write(bytes);
        }
        written += bytes.length;
    }

    boolean complete() {
        return written == size && file.length() == size;
    }

    void remove() {
        file.delete();
        file.getParentFile().delete();
    }

    // The recipient may read asynchronously, even after the chooser returns.
    static void prune(File cache) {
        File[] dirs = new File(cache, ROOT).listFiles();
        if (dirs == null) return;
        long before = System.currentTimeMillis() - SHARE_TTL;
        for (File dir : dirs) {
            if (dir.lastModified() >= before) continue;
            File[] files = dir.listFiles();
            if (files != null) for (File f : files) f.delete();
            dir.delete();
        }
    }
}
