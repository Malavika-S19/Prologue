"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    createStoryPreview,
    createStoryRequestIdentity
} = require("../services/ai/storyRequestIdentity");

const {
    buildConfirmedStoryPrompt
} = require("../services/ai/storyPromptBuilder");

const valid = {
    storyType: "normal",
    genre: "fantasy",
    mood: "happy",
    length: "short",
    language: "en"
};

const key = "story-request-001";

test("creates SHA-256 request hash", () => {
    const result = createStoryRequestIdentity(
        valid,
        key
    );

    assert.match(
        result.requestHash,
        /^[a-f0-9]{64}$/
    );
});

test("preserves idempotency key", () => {
    assert.equal(
        createStoryRequestIdentity(valid, key)
            .idempotencyKey,
        key
    );
});

test("same input produces same hash", () => {
    assert.equal(
        createStoryRequestIdentity(valid, key)
            .requestHash,
        createStoryRequestIdentity(valid, key)
            .requestHash
    );
});

test("input field order does not change hash", () => {
    const reordered = {
        language: "en",
        length: "short",
        mood: "happy",
        genre: "fantasy",
        storyType: "normal"
    };

    assert.equal(
        createStoryRequestIdentity(valid, key)
            .requestHash,
        createStoryRequestIdentity(reordered, key)
            .requestHash
    );
});

test("normalized input produces same hash", () => {
    const normalized = {
        ...valid,
        genre: " FANTASY ",
        mood: " HAPPY ",
        language: " EN "
    };

    assert.equal(
        createStoryRequestIdentity(valid, key)
            .requestHash,
        createStoryRequestIdentity(normalized, key)
            .requestHash
    );
});

for (const [field, value] of [
    ["storyType", "interactive"],
    ["genre", "mystery"],
    ["mood", "peaceful"],
    ["length", "long"],
    ["language", "ml"],
    ["title", "My Story"],
    ["customPrompt", "A magical library"]
]) {
    test(`changing ${field} changes hash`, () => {
        const changed = {
            ...valid,
            [field]: value
        };

        assert.notEqual(
            createStoryRequestIdentity(valid, key)
                .requestHash,
            createStoryRequestIdentity(changed, key)
                .requestHash
        );
    });
}

test("different key does not change payload hash", () => {
    assert.equal(
        createStoryRequestIdentity(valid, key)
            .requestHash,
        createStoryRequestIdentity(valid, "another-key")
            .requestHash
    );
});

test("Surprise Me flag does not change payload hash", () => {
    assert.equal(
        createStoryRequestIdentity(valid, key)
            .requestHash,
        createStoryRequestIdentity({
            ...valid,
            surpriseMe: true
        }, key).requestHash
    );
});

test("Surprise Me preview resolves preferences", () => {
    const preview = createStoryPreview({
        surpriseMe: true
    });

    assert.ok(preview.preferences.genre);
    assert.ok(preview.preferences.mood);
    assert.ok(preview.preferences.length);
    assert.ok(preview.creditCost >= 1);
    assert.ok(preview.creditCost <= 3);
});

test("preview preserves explicit preferences", () => {
    const preview = createStoryPreview({
        surpriseMe: true,
        genre: "mystery",
        length: "long",
        language: "ml"
    });

    assert.equal(preview.preferences.genre, "mystery");
    assert.equal(preview.preferences.language, "ml");
    assert.equal(preview.creditCost, 3);
});

test("rejects unresolved Surprise Me generation", () => {
    assert.throws(
        () => createStoryRequestIdentity({
            surpriseMe: true
        }, key),
        {code: "UNRESOLVED_STORY_PREFERENCES"}
    );
});

for (const [length, cost] of [
    ["short", 1],
    ["medium", 2],
    ["long", 3]
]) {
    test(`normal ${length} costs ${cost}`, () => {
        assert.equal(
            createStoryRequestIdentity({
                ...valid,
                length
            }, key).creditCost,
            cost
        );
    });

    test(`interactive ${length} costs one`, () => {
        assert.equal(
            createStoryRequestIdentity({
                ...valid,
                storyType: "interactive",
                length
            }, key).creditCost,
            1
        );
    });
}

for (const invalidKey of [
    "",
    null,
    123,
    "invalid key",
    "a".repeat(101)
]) {
    test(`rejects invalid key ${String(invalidKey)}`, () => {
        assert.throws(
            () => createStoryRequestIdentity(
                valid,
                invalidKey
            ),
            {code: "INVALID_IDEMPOTENCY_KEY"}
        );
    });
}

test("rejects client supplied credit cost", () => {
    assert.throws(
        () => createStoryRequestIdentity({
            ...valid,
            creditCost: 0
        }, key),
        {code: "UNEXPECTED_STORY_FIELD"}
    );
});

test("rejects client supplied request hash", () => {
    assert.throws(
        () => createStoryRequestIdentity({
            ...valid,
            requestHash: "a".repeat(64)
        }, key),
        {code: "UNEXPECTED_STORY_FIELD"}
    );
});

test("confirmed prompt is deterministic", () => {
    const identity = createStoryRequestIdentity(
        valid,
        key
    );

    const first = buildConfirmedStoryPrompt(
        identity.preferences
    );

    const second = buildConfirmedStoryPrompt(
        identity.preferences
    );

    assert.equal(first.prompt, second.prompt);
    assert.equal(first.operation, identity.operation);
});

test("confirmed preview keeps same credit operation", () => {
    const preview = createStoryPreview({
        surpriseMe: true
    });

    const {
        operation,
        ...confirmedInput
    } = preview.preferences;

    const identity = createStoryRequestIdentity(
        confirmedInput,
        key
    );

    const prompt = buildConfirmedStoryPrompt(
        identity.preferences
    );

    assert.equal(identity.operation, operation);
    assert.equal(prompt.operation, operation);
    assert.equal(
        identity.creditCost,
        preview.creditCost
    );
});

test("request identity is immutable", () => {
    const identity = createStoryRequestIdentity(
        valid,
        key
    );

    assert.ok(Object.isFrozen(identity));
    assert.ok(Object.isFrozen(identity.preferences));
});
