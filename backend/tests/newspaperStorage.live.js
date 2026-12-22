"use strict";

require("dotenv").config({ quiet: true });

const assert = require("node:assert/strict");
const sharp = require("sharp");

const {
    getCloudinary
} = require("../config/cloudinary");

const storage = require(
    "../services/newspaperStorageService"
);

function createPdf() {
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 4 0 R >>",
        "<< /Length 0 >>\nstream\nendstream"
    ];

    let pdf = "%PDF-1.4\n";
    const offsets = [0];

    objects.forEach((object, index) => {
        offsets.push(Buffer.byteLength(pdf));

        pdf += (index + 1) + " 0 obj\n" +
            object + "\nendobj\n";
    });

    const xref = Buffer.byteLength(pdf);

    pdf += "xref\n0 5\n0000000000 65535 f \n";

    for (const offset of offsets.slice(1)) {
        pdf += String(offset).padStart(10, "0") +
            " 00000 n \n";
    }

    pdf += "trailer\n<< /Size 5 /Root 1 0 R >>\n";
    pdf += "startxref\n" + xref + "\n%%EOF\n";

    return Buffer.from(pdf, "ascii");
}

async function verifyMedia(kind, buffer) {
    let reference;

    try {
        reference = await storage.uploadMedia(
            kind, buffer
        );

        assert.equal(typeof reference, "string");

        console.log(kind + ": upload passed");

        const cloudinary = getCloudinary();

        const unsignedUrl = cloudinary.url(reference, {
            resource_type: kind === "cover"
                ? "image"
                : "raw",
            type: "authenticated",
            secure: true,
            sign_url: false,
            ...(kind === "cover"
                ? { format: "webp" }
                : {})
        });

        const unsignedResponse = await fetch(
            unsignedUrl,
            { signal: AbortSignal.timeout(30000) }
        );

        assert.ok(
            [401, 403, 404].includes(
                unsignedResponse.status
            ),
            "Unexpected unsigned response: " +
                unsignedResponse.status
        );

        await unsignedResponse.body?.cancel();

        console.log(
            kind + ": unsigned access blocked"
        );

        const signedUrl = storage.createAccessUrl(
            kind, reference
        );

        const response = await fetch(signedUrl, {
            signal: AbortSignal.timeout(30000)
        });

        assert.equal(
            response.status,
            200,
            "Signed delivery failed"
        );

        const downloaded = Buffer.from(
            await response.arrayBuffer()
        );

        assert.deepEqual(downloaded, buffer);

        if (kind === "pdf") {
            const disposition =
                response.headers.get("content-disposition");

            assert.ok(
                !disposition ||
                /^inline(?:;|$)/i.test(disposition),
                "PDF must support inline delivery"
            );

            assert.equal(
                response.headers.get("content-type")
                    ?.split(";")[0],
                "application/pdf"
            );
        }

        console.log(
            kind + ": signed delivery passed"
        );

        console.log(
            kind + ": file contents verified"
        );

        console.log(
            kind + ": content type:",
            response.headers.get("content-type")
        );

        console.log(
            kind + ": content disposition:",
            response.headers.get("content-disposition")
        );

    } finally {
        if (reference) {
            try {
                await storage.deleteMedia(
                    kind, reference
                );

                console.log(
                    kind + ": temporary asset deleted"
                );
            } catch (error) {
                console.error(
                    "Cleanup required:",
                    kind,
                    reference
                );

                throw error;
            }
        }
    }
}

async function main() {
    const cover = await sharp({
        create: {
            width: 32,
            height: 32,
            channels: 3,
            background: "#eeeeee"
        }
    }).webp().toBuffer();

    await verifyMedia("cover", cover);
    await verifyMedia("pdf", createPdf());

    console.log(
        "LIVE NEWSPAPER STORAGE TEST PASSED"
    );
}

main().catch(error => {
    console.error(
        "Live storage test failed:",
        error.code ||
        error.http_code ||
        error.name
    );

    if (error instanceof assert.AssertionError) {
        console.error(error.message);
    }

    process.exitCode = 1;
});
