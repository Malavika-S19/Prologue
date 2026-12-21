"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateStoryInput
} = require("../services/ai/storyInputValidator");

const {
    GENRES,
    MOODS,
    LANGUAGES,
    LENGTH_RULES
} = require("../services/ai/storyGenerationRules");

const valid = {
    storyType: "normal",
    genre: "fantasy",
    mood: "happy",
    length: "short",
    language: "en"
};

test("accepts valid story preferences", () => {
    const result = validateStoryInput(valid);
    assert.equal(result.operation, "normal_short");
});

test("normalizes uppercase and whitespace", () => {
    const result = validateStoryInput({
        ...valid,
        genre: " FANTASY ",
        language: " ML "
    });

    assert.equal(result.genre, "fantasy");
    assert.equal(result.language, "ml");
});

for (const length of Object.keys(LENGTH_RULES)) {
    test(`normal ${length} operation`, () => {
        const result = validateStoryInput({
            ...valid,
            length
        });

        assert.equal(result.operation, `normal_${length}`);
    });

    test(`interactive ${length} operation`, () => {
        const result = validateStoryInput({
            ...valid,
            storyType: "interactive",
            length
        });

        assert.equal(result.operation, "interactive_start");
    });
}

for (const language of Object.keys(LANGUAGES)) {
    test(`supports language ${language}`, () => {
        assert.equal(
            validateStoryInput({
                ...valid,
                language
            }).language,
            language
        );
    });
}

test("accepts reader title and creative idea", () => {
    const result = validateStoryInput({
        ...valid,
        title: " The Hidden Library ",
        customPrompt: " A magical book "
    });

    assert.equal(result.title, "The Hidden Library");
    assert.equal(result.customPrompt, "A magical book");
});

test("optional text defaults to empty", () => {
    const result = validateStoryInput(valid);
    assert.equal(result.title, "");
    assert.equal(result.customPrompt, "");
});

test("Surprise Me generates valid preferences", () => {
    for (let i = 0; i < 30; i++) {
        const result = validateStoryInput({
            surpriseMe: true
        });

        assert.ok(GENRES.includes(result.genre));
        assert.ok(MOODS.includes(result.mood));
        assert.ok(Object.hasOwn(LENGTH_RULES, result.length));
    }
});

test("Surprise Me preserves explicit preferences", () => {
    const result = validateStoryInput({
        surpriseMe: true,
        genre: "mystery",
        length: "short",
        language: "ml"
    });

    assert.equal(result.genre, "mystery");
    assert.equal(result.length, "short");
    assert.equal(result.language, "ml");
});

const invalidCases = [
    [null, "INVALID_STORY_INPUT"],
    [[], "INVALID_STORY_INPUT"],
    ["story", "INVALID_STORY_INPUT"],
    [{...valid, storyType: "unknown"}, "INVALID_STORY_TYPE"],
    [{...valid, genre: "unknown"}, "INVALID_STORY_GENRE"],
    [{...valid, mood: "unknown"}, "INVALID_STORY_MOOD"],
    [{...valid, length: "huge"}, "INVALID_STORY_LENGTH"],
    [{...valid, language: "unknown"}, "INVALID_STORY_LANGUAGE"],
    [{...valid, language: "constructor"}, "INVALID_STORY_LANGUAGE"],
    [{...valid, language: "__proto__"}, "INVALID_STORY_LANGUAGE"],
    [{...valid, title: 123}, "INVALID_STORY_TITLE"],
    [{...valid, title: "a".repeat(201)}, "INVALID_STORY_TITLE"],
    [{...valid, customPrompt: "a".repeat(2001)}, "INVALID_CUSTOM_PROMPT"],
    [{...valid, customPrompt: {}}, "INVALID_CUSTOM_PROMPT"],
    [{...valid, surpriseMe: "true"}, "INVALID_SURPRISE_OPTION"],
    [{...valid, creditCost: 0}, "UNEXPECTED_STORY_FIELD"],
    [{...valid, role: "admin"}, "UNEXPECTED_STORY_FIELD"],
    [{...valid, userId: "1"}, "UNEXPECTED_STORY_FIELD"],
    [{...valid, genre: undefined}, "INVALID_STORY_GENRE"],
    [{surpriseMe: true, genre: "invalid"}, "INVALID_STORY_GENRE"]
];

invalidCases.forEach(([input, code], index) => {
    test(`rejects invalid input ${index + 1}: ${code}`, () => {
        assert.throws(
            () => validateStoryInput(input),
            {code}
        );
    });
});

test("validated preferences are immutable", () => {
    const result = validateStoryInput(valid);
    assert.ok(Object.isFrozen(result));
});
