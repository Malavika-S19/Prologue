const nodemailer = require("nodemailer");

let transporter;

const getTransporter = () => {
    const mode = process.env.EMAIL_MODE;

    if (mode === "test") {
        if (process.env.NODE_ENV !== "test") {
            throw new Error(
                "Simulated email is restricted to automated tests."
            );
        }

        if (!transporter) {
            transporter = nodemailer.createTransport({
                jsonTransport: true
            });
        }

        return transporter;
    }

    if (mode !== "gmail") {
        throw new Error("Email delivery is not configured.");
    }

    if (
        !process.env.EMAIL_USER ||
        !process.env.EMAIL_APP_PASSWORD
    ) {
        throw new Error("Gmail credentials are missing.");
    }

    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: "smtp.gmail.com",
            port: 465,
            secure: true,
            auth: {
                user: process.env.EMAIL_USER,
                pass: process.env.EMAIL_APP_PASSWORD
            },
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 20000
        });
    }

    return transporter;
};

const sendOTPEmail = async (email, otp, purpose) => {
    if (
        typeof email !== "string" ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof otp !== "string" ||
        !/^\d{6}$/.test(otp)
    ) {
        throw new Error("Invalid email delivery parameters.");
    }

    if (![
        "email_verification",
        "password_reset"
    ].includes(purpose)) {
        throw new Error("Invalid email purpose.");
    }

    const isVerification = purpose === "email_verification";

    const subject = isVerification
        ? "Verify your Prologue account"
        : "Reset your Prologue password";

    const heading = isVerification
        ? "Welcome to Prologue!"
        : "Password reset request";

    const description = isVerification
        ? "Use this code to verify your email address."
        : "Use this code to continue resetting your password.";

    const text = [
        heading,
        description,
        "Your verification code: " + otp,
        "This code expires in 5 minutes.",
        "Never share this code with anyone.",
        "If you did not request this, ignore this email.",
        "Prologue - The Reading Club"
    ].join("\n\n");

    const html = `
        <div style="background:#f4f0ea;padding:24px;
                    font-family:Arial,sans-serif;">
            <div style="max-width:480px;margin:auto;
                        background:#ffffff;padding:32px;
                        border-radius:12px;color:#30251e;">
                <h1 style="font-family:Georgia,serif;
                           color:#543b2b;">
                    PROLOGUE
                </h1>
                <p>The Reading Club</p>
                <hr style="border:0;border-top:1px solid #ddd;">
                <h2>${heading}</h2>
                <p>${description}</p>
                <div style="background:#eee6dc;
                            padding:20px;text-align:center;
                            font-size:32px;font-weight:bold;
                            letter-spacing:8px;">
                    ${otp}
                </div>
                <p>This code expires in 5 minutes.</p>
                <p>Never share this code with anyone.</p>
                <p>If you did not request this,
                   you can ignore this email.</p>
                <hr style="border:0;border-top:1px solid #ddd;">
                <p style="font-size:12px;color:#777;">
                    Prologue - The Reading Club
                </p>
            </div>
        </div>
    `;

    const sender = process.env.EMAIL_MODE === "test"
        ? "test@example.com"
        : process.env.EMAIL_USER;

    const result = await getTransporter().sendMail({
        from: {
            name: "Prologue - The Reading Club",
            address: sender
        },
        to: email,
        subject,
        text,
        html
    });

    return {
        messageId: result.messageId,
        simulated: process.env.EMAIL_MODE === "test"
    };
};

const verifyEmailConnection = async () => {
    const mailer = getTransporter();

    if (process.env.EMAIL_MODE === "test") {
        return true;
    }

    return mailer.verify();
};

module.exports = {
    sendOTPEmail,
    verifyEmailConnection
};
