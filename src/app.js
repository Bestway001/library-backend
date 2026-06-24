const express = require("express");
const cors = require("cors");
require("dotenv").config();

const authRoutes = require("./routes/auth");
const bookRoutes = require("./routes/books");
const loanRoutes = require("./routes/loans");
const reservationRoutes = require("./routes/reservations");
const fineRoutes = require("./routes/fines");
const userRoutes = require("./routes/users");
const reportRoutes = require("./routes/reports");
const notificationRoutes = require("./routes/notifications");
const { startScheduler } = require("./jobs/scheduler");

const allowedOrigins = [
  "http://localhost:5173", // local dev
  "https://library-frontend-pearl.vercel.app", // your live frontend
];

app.use(
  cors({
    origin: function (origin, callback) {
      // allow tools like curl/Postman (no origin) and any listed origin
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      callback(new Error("Not allowed by CORS"));
    },
  }),
);

app.get("/", (req, res) => res.json({ status: "Library API is running" }));
app.use("/api/auth", authRoutes);
app.use("/api/books", bookRoutes);
app.use("/api/loans", loanRoutes);
app.use("/api/reservations", reservationRoutes);
app.use("/api/fines", fineRoutes);
app.use("/api/users", userRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/notifications", notificationRoutes);

// const PORT = process.env.PORT || 5000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
  startScheduler();
});
