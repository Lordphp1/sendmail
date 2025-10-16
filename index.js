// server.js (CommonJS version for pkg)
const express = require("express");
const dotenv = require("dotenv");
const bodyParser = require("body-parser");
const nodemailer = require("nodemailer");
const fs = require("fs").promises;
const path = require("path");

dotenv.config();
const app = express();

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Queue file to persist emails
const QUEUE_FILE = path.join(__dirname, "email_queue.json");
let emailQueue = [];
let isSending = false;
let totalEmails = 0;
let sentEmails = 0;

// Load queue on startup
async function loadQueue() {
  try {
    const data = await fs.readFile(QUEUE_FILE, "utf-8");
    const savedData = JSON.parse(data);
    emailQueue = savedData.queue || [];
    totalEmails = savedData.totalEmails || emailQueue.length;
    sentEmails = savedData.sentEmails || 0;
    console.log(`📂 Loaded ${emailQueue.length} emails from queue`);
  } catch (err) {
    console.log("📂 No existing queue found, starting fresh");
    emailQueue = [];
    totalEmails = 0;
    sentEmails = 0;
  }
}

// Save queue to file
async function saveQueue() {
  await fs.writeFile(QUEUE_FILE, JSON.stringify({
    queue: emailQueue,
    totalEmails,
    sentEmails
  }, null, 2));
}

// Create mail transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === "true",
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Format time to 12-hour with AM/PM
function formatTime12Hour(date) {
  let hours = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${ampm}`;
}

// Process queue continuously
async function processQueue() {
  if (isSending || emailQueue.length === 0) return;

  isSending = true;
  console.log(`🔄 Processing queue (${emailQueue.length} emails remaining)...`);

  while (emailQueue.length > 0) {
    const emailData = emailQueue[0];
    console.log(`➡️ Sending to ${emailData.to} (${emailQueue.length} left)`);

    try {
      const htmlMessage = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${emailData.message.replace(/\n/g, '<br>')}
          ${emailData.unsubscribeUrl ? `<hr style="margin: 30px 0; border: none; border-top: 1px solid #ddd;"><p style="font-size: 12px; color: #666;">If you wish to unsubscribe, <a href="${emailData.unsubscribeUrl}">click here</a>.</p>` : ''}
        </div>
      `;

      await transporter.sendMail({
        from: `"${emailData.senderName}" <${process.env.FROM_EMAIL}>`,
        to: emailData.to,
        subject: emailData.subject,
        text: emailData.message + (emailData.unsubscribeUrl ? `\n\nUnsubscribe: ${emailData.unsubscribeUrl}` : ''),
        html: htmlMessage,
        replyTo: emailData.replyTo,
        headers: {
          'X-Mailer': 'Custom Mailer',
          'List-Unsubscribe': emailData.unsubscribeUrl ? `<${emailData.unsubscribeUrl}>` : undefined,
        },
      });

      console.log(`✅ Sent to ${emailData.to}`);
      
      emailQueue.shift();
      sentEmails++;
      await saveQueue();

      if (emailQueue.length > 0) {
        console.log("⏱ Waiting 72 seconds...");
        await sleep(72000);
      }
    } catch (err) {
      console.error(`❌ Failed to send to ${emailData.to}:`, err.message);
      
      emailQueue.shift();
      emailQueue.push({ ...emailData, retries: (emailData.retries || 0) + 1 });
      await saveQueue();

      if (emailData.retries >= 3) {
        console.log(`⚠️ Skipping ${emailData.to} after 3 failed attempts`);
        emailQueue.shift();
        sentEmails++;
        await saveQueue();
      }
      
      await sleep(5000);
    }
  }

  console.log("🎉 Queue processed!");
  totalEmails = 0;
  sentEmails = 0;
  await saveQueue();
  isSending = false;
}

// Serve the form
app.get("/", (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Email Sender Desktop</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      min-height: 100vh;
      padding: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .container {
      background: white;
      border-radius: 16px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3);
      max-width: 700px;
      width: 100%;
      padding: 40px;
    }
    h1 {
      color: #333;
      margin-bottom: 10px;
      font-size: 28px;
    }
    .subtitle {
      color: #666;
      margin-bottom: 30px;
      font-size: 14px;
    }
    .queue-status {
      background: #f0f4ff;
      padding: 15px;
      border-radius: 8px;
      margin-bottom: 20px;
      border-left: 4px solid #667eea;
    }
    .queue-status h3 {
      font-size: 14px;
      color: #667eea;
      margin-bottom: 8px;
    }
    .queue-status p {
      font-size: 13px;
      color: #666;
      margin-bottom: 4px;
    }
    .progress-container {
      margin-top: 12px;
      background: #e0e0e0;
      border-radius: 10px;
      height: 28px;
      overflow: hidden;
      position: relative;
      display: none;
    }
    .progress-container.active {
      display: block;
    }
    .progress-bar {
      height: 100%;
      background: linear-gradient(90deg, #667eea 0%, #764ba2 100%);
      transition: width 0.5s ease;
      position: relative;
    }
    .progress-text {
      position: absolute;
      width: 100%;
      text-align: center;
      line-height: 28px;
      font-size: 13px;
      font-weight: 700;
      color: #fff;
      text-shadow: 0 1px 2px rgba(0,0,0,0.3);
      z-index: 2;
      left: 0;
      top: 0;
    }
    .form-group {
      margin-bottom: 20px;
    }
    label {
      display: block;
      margin-bottom: 8px;
      color: #333;
      font-weight: 500;
      font-size: 14px;
    }
    input[type="text"],
    input[type="email"],
    textarea {
      width: 100%;
      padding: 12px;
      border: 2px solid #e0e0e0;
      border-radius: 8px;
      font-size: 14px;
      transition: border-color 0.3s;
      font-family: inherit;
    }
    input:focus, textarea:focus {
      outline: none;
      border-color: #667eea;
    }
    textarea {
      resize: vertical;
      min-height: 120px;
    }
    .recipients-input {
      min-height: 100px;
    }
    .hint {
      font-size: 12px;
      color: #999;
      margin-top: 5px;
    }
    button {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      border: none;
      padding: 14px 32px;
      border-radius: 8px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      width: 100%;
      transition: transform 0.2s, box-shadow 0.2s;
    }
    button:hover:not(:disabled) {
      transform: translateY(-2px);
      box-shadow: 0 8px 20px rgba(102, 126, 234, 0.4);
    }
    button:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .status {
      margin-top: 20px;
      padding: 15px;
      border-radius: 8px;
      display: none;
      font-size: 14px;
      animation: slideIn 0.3s ease;
    }
    @keyframes slideIn {
      from { opacity: 0; transform: translateY(-10px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .status.success {
      background: #d4edda;
      color: #155724;
      border: 1px solid #c3e6cb;
      display: block;
    }
    .status.error {
      background: #f8d7da;
      color: #721c24;
      border: 1px solid #f5c6cb;
      display: block;
    }
    .loading {
      display: inline-block;
      width: 16px;
      height: 16px;
      border: 3px solid rgba(255,255,255,.3);
      border-radius: 50%;
      border-top-color: white;
      animation: spin 0.8s linear infinite;
      margin-right: 8px;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    .hidden {
      display: none !important;
    }
    .completion-time {
      font-size: 13px;
      color: #667eea;
      font-weight: 500;
      margin-top: 4px;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>📧 Email Sender Desktop</h1>
    <p class="subtitle">Standalone application - works offline!</p>
    
    <div class="queue-status">
      <h3>Queue Status</h3>
      <p id="queueInfo">Loading...</p>
      <p id="completionTime" style="display: none;"></p>
      <div class="progress-container" id="progressContainer">
        <div class="progress-text" id="progressText">0%</div>
        <div class="progress-bar" id="progressBar" style="width: 0%"></div>
      </div>
    </div>

    <form id="emailForm">
      <div class="form-group">
        <label for="senderName">Sender Name *</label>
        <input type="text" id="senderName" name="senderName" required placeholder="John Doe">
      </div>

      <div class="form-group">
        <label for="subject">Subject Line *</label>
        <input type="text" id="subject" name="subject" required placeholder="Important Update">
      </div>

      <div class="form-group">
        <label for="message">Message *</label>
        <textarea id="message" name="message" required placeholder="Your email message here..."></textarea>
      </div>

      <div class="form-group">
        <label for="recipients">Recipients *</label>
        <textarea id="recipients" name="recipients" class="recipients-input" required placeholder="email1@example.com&#10;email2@example.com&#10;email3@example.com"></textarea>
        <div class="hint">Enter one email address per line</div>
      </div>

      <div class="form-group">
        <label for="unsubscribeUrl">Unsubscribe URL (optional)</label>
        <input type="text" id="unsubscribeUrl" name="unsubscribeUrl" placeholder="https://yoursite.com/unsubscribe">
      </div>

      <button type="submit" id="submitBtn">Add to Queue & Send</button>
    </form>

    <div id="status" class="status"></div>
  </div>

  <script>
    const form = document.getElementById('emailForm');
    const statusDiv = document.getElementById('status');
    const submitBtn = document.getElementById('submitBtn');
    const queueInfo = document.getElementById('queueInfo');
    const completionTime = document.getElementById('completionTime');
    const progressContainer = document.getElementById('progressContainer');
    const progressBar = document.getElementById('progressBar');
    const progressText = document.getElementById('progressText');

    async function updateQueueStatus() {
      try {
        const res = await fetch('/queue-status');
        const data = await res.json();
        
        if (data.totalEmails > 0) {
          const percentage = Math.round((data.sentEmails / data.totalEmails) * 100);
          queueInfo.textContent = \`📬 \${data.sentEmails} of \${data.totalEmails} sent (\${data.remaining} remaining)\`;
          
          if (data.estimatedCompletion) {
            completionTime.textContent = \`⏰ Estimated completion: \${data.estimatedCompletion}\`;
            completionTime.style.display = 'block';
          } else {
            completionTime.style.display = 'none';
          }
          
          progressContainer.classList.add('active');
          progressBar.style.width = percentage + '%';
          progressText.textContent = percentage + '%';
        } else {
          queueInfo.textContent = '✅ Queue is empty';
          completionTime.style.display = 'none';
          progressContainer.classList.remove('active');
          progressBar.style.width = '0%';
        }
      } catch (err) {
        queueInfo.textContent = '❌ Could not fetch queue status';
        console.error('Status update error:', err);
      }
    }

    updateQueueStatus();
    setInterval(updateQueueStatus, 3000);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      
      const formData = new FormData(form);
      const recipients = formData.get('recipients')
        .split('\\n')
        .map(email => email.trim())
        .filter(email => email.length > 0);

      if (recipients.length === 0) {
        showStatus('Please enter at least one recipient email.', 'error');
        return;
      }

      const data = {
        senderName: formData.get('senderName'),
        subject: formData.get('subject'),
        message: formData.get('message'),
        unsubscribeUrl: formData.get('unsubscribeUrl'),
        recipients: recipients
      };

      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="loading"></span>Adding to queue...';
      statusDiv.className = 'status';
      statusDiv.style.display = 'none';

      try {
        const response = await fetch('/send-emails', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        });

        const result = await response.json();

        if (response.ok) {
          showStatus('✅ ' + result.message, 'success');
          updateQueueStatus();
        } else {
          showStatus('❌ ' + result.message, 'error');
        }
      } catch (error) {
        showStatus('❌ Network error: ' + error.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = 'Add to Queue & Send';
      }
    });

    function showStatus(message, type) {
      statusDiv.textContent = message;
      statusDiv.className = 'status ' + type;
      statusDiv.style.display = 'block';
    }
  </script>
</body>
</html>
  `);
});

app.post("/send-emails", async (req, res) => {
  try {
    const { senderName, subject, message, recipients, unsubscribeUrl } = req.body;

    if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ message: "Recipients required." });
    }

    const replyTo = process.env.REPLY_TO_EMAIL || process.env.FROM_EMAIL;

    for (const recipient of recipients) {
      emailQueue.push({
        to: recipient,
        senderName,
        replyTo,
        subject,
        message,
        unsubscribeUrl,
        addedAt: new Date().toISOString(),
        retries: 0
      });
    }

    if (totalEmails === 0) {
      totalEmails = recipients.length;
      sentEmails = 0;
    } else {
      totalEmails += recipients.length;
    }

    await saveQueue();
    console.log(`📬 Added ${recipients.length} emails to queue`);

    res.json({
      message: `Added ${recipients.length} emails to queue. They will be sent automatically.`,
    });

    processQueue();
  } catch (err) {
    console.error("❌ Error adding to queue:", err);
    return res.status(500).json({ message: "Server error", error: err.message });
  }
});

app.get("/queue-status", (req, res) => {
  const remaining = emailQueue.length;
  let estimatedCompletion = null;
  
  if (remaining > 0) {
    const msRemaining = remaining * 72000;
    const completionDate = new Date(Date.now() + msRemaining);
    estimatedCompletion = formatTime12Hour(completionDate);
  }
  
  res.json({
    remaining,
    isSending,
    totalEmails,
    sentEmails,
    estimatedCompletion
  });
});

app.get("/health", (req, res) => res.json({ ok: true }));

loadQueue().then(() => {
  processQueue();
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`🚀 Email Sender running on http://localhost:${port}`);
  console.log(`📧 Open http://localhost:${port} in your browser`);
  console.log(`💡 To stop: Press Ctrl+C`);
});