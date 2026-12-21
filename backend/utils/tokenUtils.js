const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");

const getSecret = () => {
    const secret = process.env.JWT_SECRET;

    if (!secret || !/^[a-fA-F0-9]{128}$/.test(secret)) {
        throw new Error("Invalid JWT_SECRET configuration.");
    }

    return Buffer.from(secret, "hex");
};

const generateToken = (userId, sessionId) => {
    return jwt.sign(
        { sid: String(sessionId) },
        getSecret(),
        {
            subject: String(userId),
            expiresIn: "24h",
            algorithm: "HS256",
            issuer: "prologue-api",
            audience: "prologue-web"
        }
    );
};

const verifyToken = (token) => {
    return jwt.verify(token, getSecret(), {
        algorithms: ["HS256"],
        issuer: "prologue-api",
        audience: "prologue-web"
    });
};

const generateRandomToken = () => {
    return crypto.randomBytes(32).toString("hex");
};

const hashToken = (token) => {
    return crypto
        .createHash("sha256")
        .update(token)
        .digest("hex");
};

module.exports = {
    generateToken,
    verifyToken,
    generateRandomToken,
    hashToken
};
