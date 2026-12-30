import jwt from "jsonwebtoken";
import config from "../config/environment.js";

const generateToken = (id, role) => {
  const payload = role ? { id, role } : { id };
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
};

export default generateToken;
