"use strict";

const model = require("../models/newspaperMediaModel");
const storage = require("../services/newspaperStorageService");

const {
    processCover,
    validatePdf
} = require("../validators/newspaperMediaValidator");

const {
    endpoint
} = require("./newspaperController");

async function cleanup(kind, reference) {
    if (!reference) {
        return true;
    }

    try {
        await storage.deleteMedia(kind, reference);
        return true;
    } catch (error) {
        console.error(
            "Newspaper media cleanup required:",
            kind,
            reference,
            error.code || error.name
        );

        return false;
    }
}

function upload(kind) {
    return endpoint(async (req, res) => {
        const adminId = req.user.id;
        const issueId = req.params.id;

        await model.checkDraft(adminId, issueId);

        const buffer = kind === "cover"
            ? await processCover(req.file.buffer)
            : validatePdf(req.file.buffer);

        const reference = await storage.uploadMedia(
            kind, buffer
        );

        let result;

        try {
            result = await model.replaceMedia(
                adminId,
                issueId,
                kind,
                reference
            );
        } catch (error) {
            if ([
                "NEWSPAPER_FORBIDDEN",
                "NEWSPAPER_ISSUE_NOT_FOUND",
                "NEWSPAPER_INVALID_STATE"
            ].includes(error.code)) {
                await cleanup(kind, reference);
            } else {
                console.error(
                    "Newspaper media requires reconciliation:",
                    kind,
                    reference,
                    error.code || error.name
                );
            }

            throw error;
        }

        const cleaned = await cleanup(
            kind,
            result.previousReference
        );

        res.json({
            issueId,
            kind,
            updated: true,
            mediaUrl: "/api/newspaper/admin/issues/" +
                issueId + "/media/" + kind,
            cleanupPending: !cleaned
        });
    });
}

const remove = endpoint(async (req, res) => {
    const kind = req.params.kind;

    const result = await model.replaceMedia(
        req.user.id,
        req.params.id,
        kind,
        null
    );

    const cleaned = await cleanup(
        kind,
        result.previousReference
    );

    res.json({
        issueId: req.params.id,
        kind,
        removed: true,
        cleanupPending: !cleaned
    });
});

function access(admin) {
    return endpoint(async (req, res) => {
        const kind = req.params.kind;

        const reference = await model.getMedia(
            req.params.id,
            kind,
            admin ? req.user.id : undefined
        );

        const url = storage.createAccessUrl(
            kind, reference
        );

        res.set("Cache-Control", "no-store");
        res.redirect(302, url);
    });
}

module.exports = {
    uploadCover: upload("cover"),
    uploadPdf: upload("pdf"),
    remove,
    adminAccess: access(true),
    publicAccess: access(false)
};
