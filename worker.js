// worker.js
import { Worker } from "bullmq";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { connection } from "./redis.js";

dotenv.config();

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === "true", // true for 465
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// worker
const worker = new Worker(
  "email-queue",
  async (job) => {
    const { recipient, subject, message, senderName, replyTo } = job.data;

    // send email
    await transporter.sendMail({
      from: `"${senderName}" <${process.env.FROM_EMAIL}>`,
      to: recipient,
      subject,
      text: message,
      replyTo,
      // html: messageHtml // if you support HTML
    });

    console.log(`Email sent to ${recipient} (job ${job.id})`);

    // wait 72 seconds to respect 50 emails/hour = 1 per 1.2 min
    await new Promise((r) => setTimeout(r, 72 * 1000));
  },
  { connection }
);

worker.on("completed", (job) => console.log(`✅ Job completed ${job.id}`));
worker.on("failed", (job, err) => console.error(`❌ Job failed ${job.id}`, err));
