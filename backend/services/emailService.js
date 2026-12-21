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

    const templates = {
        email_verification: {
            subject: "Verify your Prologue account",
            heading: "Welcome to Prologue!",
            description: "Use this code to verify your email address."
        },
        password_reset: {
            subject: "Reset your Prologue password",
            heading: "Password reset request",
            description: "Use this code to continue resetting your password."
        },
        email_change: {
            subject: "Verify your new Prologue email",
            heading: "Email address change",
            description: "Use this code to verify your new email address."
        },
        account_reactivation: {
            subject: "Reactivate your Prologue account",
            heading: "Welcome back to Prologue!",
            description: "Use this code to reactivate your account."
        },
        account_deletion: {
            subject: "Confirm your Prologue account deletion",
            heading: "Account deletion request",
            description: "Use this code to schedule account deletion. You will have seven days to cancel the request."
        },
        account_deletion_cancellation: {
            subject: "Cancel your Prologue account deletion",
            heading: "Cancel account deletion",
            description: "Use this code to cancel your scheduled account deletion and restore access."
        }
    };

    if (!Object.hasOwn(templates, purpose)) {
        throw new Error("Invalid email purpose.");
    }

    const {
        subject,
        heading,
        description
    } = templates[purpose];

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

const sendEmailChangeNotification = async (oldEmail) => {
    if (
        typeof oldEmail !== "string" ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(oldEmail)
    ) {
        throw new Error("Invalid notification recipient.");
    }

    const subject = "Security alert: Prologue email changed";

    const text = [
        "Your Prologue account email address has been changed.",
        "Existing login sessions have been revoked.",
        "If you made this change, no further action is required.",
        "If you did not authorize this change, contact the Prologue team immediately.",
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
                <h2>Account security alert</h2>
                <p>Your Prologue account email address
                   has been changed.</p>
                <p>Existing login sessions have been revoked.</p>
                <p>If you made this change,
                   no further action is required.</p>
                <p>If you did not authorize this change,
                   contact the Prologue team immediately.</p>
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
        to: oldEmail,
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
    sendEmailChangeNotification,
    verifyEmailConnection
};
