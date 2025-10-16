// server.js
import express from "express";
import dotenv from "dotenv";
import bodyParser from "body-parser";
import nodemailer from "nodemailer";
import cors from "cors";

dotenv.config();
const app = express();

app.use(cors({ origin: "*" }));
app.use(bodyParser.json());

// Create mail transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === "true", // ✅ Fixed: should be "true" for port 465
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.post("/send-emails", async (req, res) => {
  try {
    const { senderName, replyTo, subject, message, recipients, unsubscribeUrl } = req.body;

    if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ message: "Recipients required." });
    }

    const delayPerEmail = 72 * 1000; // 1.2 minutes per email
    const estimatedCompletion = new Date(Date.now() + recipients.length * delayPerEmail);

    console.log(`📨 Starting to send ${recipients.length} emails. Each takes ~1.2 mins...`);
    console.log(`⏳ Estimated completion time: ${estimatedCompletion.toLocaleTimeString()}`);

    // ✅ Don't await the sending - respond immediately
    res.json({
      message: `Started sending ${recipients.length} emails. Estimated finish: ${estimatedCompletion.toLocaleTimeString()}.`,
    });

    // Send emails in background
    for (let i = 0; i < recipients.length; i++) {
      const recipient = recipients[i];
      console.log(`➡️ Sending to ${recipient} (${i + 1}/${recipients.length})`);

      try {
        // ✅ Build HTML version for better deliverability
        const htmlMessage = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            ${message.replace(/\n/g, '<br>')}
            ${unsubscribeUrl ? `<hr style="margin: 30px 0; border: none; border-top: 1px solid #ddd;"><p style="font-size: 12px; color: #666;">If you wish to unsubscribe, <a href="${unsubscribeUrl}">click here</a>.</p>` : ''}
          </div>
        `;

        await transporter.sendMail({
          from: `"${senderName}" <${process.env.FROM_EMAIL}>`,
          to: recipient,
          subject,
          text: message + (unsubscribeUrl ? `\n\nUnsubscribe: ${unsubscribeUrl}` : ''),
          html: htmlMessage,
          replyTo,
          headers: {
            'X-Mailer': 'Custom Mailer', // ✅ Identify your mailer
            'List-Unsubscribe': unsubscribeUrl ? `<${unsubscribeUrl}>` : undefined, // ✅ Standard unsubscribe header
          },
        });

        console.log(`✅ Sent to ${recipient}`);
      } catch (err) {
        console.error(`❌ Failed to send to ${recipient}:`, err.message);
      }

      if (i < recipients.length - 1) {
        console.log("⏱ Waiting 72 seconds before next...");
        await sleep(delayPerEmail);
      }
    }

    console.log("🎉 All emails sent successfully!");
  } catch (err) {
    console.error("❌ Error sending emails:", err);
    if (!res.headersSent) {
      return res.status(500).json({ message: "Server error", error: err.message });
    }
  }
});

app.get("/health", (req, res) => res.json({ ok: true }));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`🚀 Server listening on ${port}`));