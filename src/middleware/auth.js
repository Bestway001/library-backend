const jwt = require("jsonwebtoken");

// Verifies the token and attaches the user to the request
function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "No token provided" });
  }
  const token = header.split(" ")[1];
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET); // { id, role }
    next(); // token is valid, carry on to the route
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

// Only lets certain roles through. Use AFTER authenticate.
function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    next();
  };
}

module.exports = { authenticate, authorize };
