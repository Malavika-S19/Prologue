"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    createContinuationIdentity,
    buildContinuationPrompt
} = require("../services/ai/storyContinuationPrompt");

const {
    validateContinuationResponse
} = require("../services/ai/storyContinuationValidator");

const context = {
    storyId: "1",
    chapterId: "2",
    choiceId: "3",
    storyTitle: "The Hidden Library",
    chapterTitle: "The Secret Door",
    contextSummary: "A reader discovers a library.",
    content: "The reader approaches a secret door.",
    choiceText: "Open the door",
    nextChapterId: null,
    chapterNumber: 1,
    nextChapterNumber: 2,
    maxChapters: 3,
    language: "en",
    shouldEnd: false,
    operation: "continue_chapter"
};

function response(overrides = {}) {
    return JSON.stringify({
        chapterTitle: "Beyond the Door",
        content: "A mysterious room appears.",
        contextSummary: "The reader enters the room.",
        choices: [
            "Explore the room",
            "Read the book",
            "Return outside"
        ],
        ...overrides
    });
}

test("Continuation costs one credit", () => {
    assert.equal(
        createContinuationIdentity(context, "test-key").creditCost,
        1
    );
});

test("Continuation identity is deterministic", () => {
    assert.equal(
        createContinuationIdentity(context, "key-one").requestHash,
        createContinuationIdentity(context, "key-two").requestHash
    );
});

test("Different choices produce different hashes", () => {
    assert.notEqual(
        createContinuationIdentity(context, "test-key").requestHash,
        createContinuationIdentity({
            ...context,
            choiceId: "4"
        }, "test-key").requestHash
    );
});

test("Invalid idempotency key is rejected", () => {
    assert.throws(() =>
        createContinuationIdentity(context, "")
    );
});

test("Prompt contains selected choice", () => {
    const prompt = buildContinuationPrompt(context);
    assert.ok(prompt.includes("Open the door"));
    assert.ok(prompt.includes("The Hidden Library"));
});

test("Ending prompt requires no choices", () => {
    assert.ok(buildContinuationPrompt({
        ...context,
        shouldEnd: true
    }).includes("Return no choices"));
});

test("Valid continuation contains three choices", () => {
    const result = validateContinuationResponse(response(), false);
    assert.equal(result.choices.length, 3);
    assert.equal(result.isEnding, false);
});

test("Valid ending contains no choices", () => {
    const result = validateContinuationResponse(
        response({ choices: [] }), true
    );
    assert.equal(result.isEnding, true);
    assert.equal(result.choices.length, 0);
});

test("Invalid JSON is rejected", () => {
    assert.throws(() =>
        validateContinuationResponse("invalid JSON", false)
    );
});

test("Duplicate choices are rejected", () => {
    assert.throws(() =>
        validateContinuationResponse(
            response({ choices: ["Open", "open", "Leave"] }),
            false
        )
    );
});

test("Missing choices are rejected", () => {
    assert.throws(() =>
        validateContinuationResponse(
            response({ choices: [] }), false
        )
    );
});

test("Ending with choices is rejected", () => {
    assert.throws(() =>
        validateContinuationResponse(response(), true)
    );
});

test("Unexpected fields are rejected", () => {
    assert.throws(() =>
        validateContinuationResponse(
            response({ extra: true }), false
        )
    );
});

test("Empty chapter content is rejected", () => {
    assert.throws(() =>
        validateContinuationResponse(
            response({ content: "" }), false
        )
    );
});

test("Oversized chapter title is rejected", () => {
    assert.throws(() =>
        validateContinuationResponse(
            response({ chapterTitle: "a".repeat(201) }),
            false
        )
    );
});

test("Ending generation costs one credit", () => {
    assert.equal(
        createContinuationIdentity({
            ...context,
            shouldEnd: true,
            operation: "generate_ending"
        }, "ending-test").creditCost,
        1
    );
});
