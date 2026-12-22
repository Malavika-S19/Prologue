"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");

const {
    validateKind,
    processCover,
    validatePdf,
    COVER_LIMIT,
    PDF_LIMIT
} = require("../validators/newspaperMediaValidator");

const {
    validateReference,
    resourceType
} = require("../services/newspaperStorageService");

const invalid = {
    code: "INVALID_NEWSPAPER_MEDIA"
};

const uuid = "12345678-1234-1234-1234-123456789abc";

test("Accept cover kind", () => {
    assert.equal(validateKind("cover"), "cover");
});

test("Accept PDF kind", () => {
    assert.equal(validateKind("pdf"), "pdf");
});

test("Reject unsupported media kind", () => {
    assert.throws(() => validateKind("video"), invalid);
});

test("Process valid PNG cover into WebP", async () => {
    const input = await sharp({
        create: {
            width: 100,
            height: 100,
            channels: 3,
            background: "#ffffff"
        }
    }).png().toBuffer();

    const output = await processCover(input);
    const metadata = await sharp(output).metadata();

    assert.equal(metadata.format, "webp");
});

test("Reject invalid cover content", async () => {
    await assert.rejects(
        processCover(Buffer.from("not an image")),
        invalid
    );
});

test("Reject empty cover", async () => {
    await assert.rejects(
        processCover(Buffer.alloc(0)),
        invalid
    );
});

test("Reject oversized cover", async () => {
    await assert.rejects(
        processCover(Buffer.alloc(COVER_LIMIT + 1)),
        invalid
    );
});

test("Accept basic PDF signature", () => {
    const pdf = Buffer.from(
        "%PDF-1.7\nExample PDF content\n%%EOF\n"
    );

    assert.equal(validatePdf(pdf), pdf);
});

test("Reject invalid PDF signature", () => {
    assert.throws(() => validatePdf(Buffer.from(
        "Invalid file content\n%%EOF\n"
    )), invalid);
});

test("Reject PDF missing EOF marker", () => {
    assert.throws(() => validatePdf(Buffer.from(
        "%PDF-1.7\nIncomplete PDF content"
    )), invalid);
});

test("Reject oversized PDF", () => {
    assert.throws(
        () => validatePdf(Buffer.alloc(PDF_LIMIT + 1)),
        invalid
    );
});

test("Reject empty PDF", () => {
    assert.throws(
        () => validatePdf(Buffer.alloc(0)),
        invalid
    );
});

test("Accept newspaper cover reference", () => {
    const id = "prologue/newspaper/covers/" + uuid;

    assert.equal(validateReference("cover", id), id);
});

test("Accept newspaper PDF reference", () => {
    const id = "prologue/newspaper/pdfs/" + uuid + ".pdf";

    assert.equal(validateReference("pdf", id), id);
});

test("Reject profile picture reference", () => {
    assert.throws(() => validateReference(
        "cover",
        "prologue/profile-pictures/" + uuid
    ), invalid);
});

test("Reject external URL as media reference", () => {
    assert.throws(() => validateReference(
        "pdf",
        "https://example.com/document.pdf"
    ), invalid);
});

test("Reject PDF reference as cover", () => {
    assert.throws(() => validateReference(
        "cover",
        "prologue/newspaper/pdfs/" + uuid + ".pdf"
    ), invalid);
});

test("Cover uses image resource type", () => {
    assert.equal(resourceType("cover"), "image");
});

test("PDF uses raw resource type", () => {
    assert.equal(resourceType("pdf"), "raw");
});
