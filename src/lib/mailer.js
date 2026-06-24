// Dev mailer: logs the reset link to the server console so you can test now.
// To go live, replace the body of sendMail with a real provider call (see note).
async function sendMail({ to, subject, text }) {
  console.log("\n========== EMAIL (dev mode) ==========");
  console.log("To:     ", to);
  console.log("Subject:", subject);
  console.log(text);
  console.log("======================================\n");
}

module.exports = { sendMail };
