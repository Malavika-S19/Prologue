"use strict";

const errors = Object.freeze({
    INVALID_LIBRARY_INPUT: 400,
    INVALID_PUBLICATION_INPUT: 400,
    INVALID_MODERATION_INPUT: 400,
    INVALID_CONTRIBUTION_INPUT: 400,
    INVALID_REPORT_INPUT: 400,

    LIBRARY_USER_INELIGIBLE: 403,
    PUBLICATION_MODERATION_FORBIDDEN: 403,
    PUBLICATION_SELF_MODERATION: 403,
    REPORT_SELF_MODERATION: 403,
    READER_BRANCHING_DISABLED: 403,
    BRANCH_PUBLICATION_FORBIDDEN: 403,
    CONTRIBUTIONS_DISABLED: 403,
    CONTRIBUTION_OWN_STORY: 403,
    READER_BRANCH_OWN_STORY: 403,
    REPORT_OWN_STORY: 403,

    LIBRARY_STORY_NOT_FOUND: 404,
    PUBLICATION_NOT_FOUND: 404,
    PUBLICATION_STORY_NOT_FOUND: 404,
    PUBLICATION_CHAPTER_NOT_FOUND: 404,
    CONTRIBUTION_NOT_FOUND: 404,
    REPORT_NOT_FOUND: 404,
    REVIEW_NOT_FOUND: 404,
    REVIEW_INVALID_STATE: 409,
    PUBLIC_READING_SESSION_NOT_FOUND: 404,

    PUBLICATION_ALREADY_PENDING: 409,
    PUBLICATION_INVALID_STATE: 409,
    PUBLICATION_VERSION_LIMIT: 409,
    PUBLICATION_EMPTY_STORY: 409,
    PUBLICATION_INVALID_STRUCTURE: 409,
    PUBLICATION_INTERACTIVE_REQUIRED: 409,
    PUBLICATION_NEWER_VERSION: 409,
    PUBLICATION_CURRENT_EXISTS: 409,
    CONTRIBUTION_INVALID_STATE: 409,
    CONTRIBUTION_ENDING_PARENT: 409,
    CONTRIBUTION_SOURCE_UNAVAILABLE: 409,
    CONTRIBUTION_PARENT_CHANGED: 409,
    CONTRIBUTION_CHAPTER_LIMIT: 409,
    CONTRIBUTION_CHOICE_LIMIT: 409,
    CONTRIBUTOR_UNAVAILABLE: 409,
    REPORT_ALREADY_EXISTS: 409,
    REPORT_INVALID_STATE: 409,
    PUBLIC_READING_SESSION_CLOSED: 409,
    PUBLIC_READING_PROGRESS_NOT_FOUND: 409
});

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res);
        } catch (error) {
            if (Object.hasOwn(errors, error.code)) {
                return res.status(errors[error.code]).json({
                    code: error.code,
                    message: error.code
                        .toLowerCase()
                        .replaceAll("_", " ")
                });
            }

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    code: "RESOURCE_CONFLICT",
                    message: "The resource already exists."
                });
            }

            next(error);
        }
    };
}

module.exports = { endpoint };
