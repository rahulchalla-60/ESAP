import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

/**
 * Validates that required environment variables are present
 * @throws {Error} If required environment variables are missing
 */
const validateEnvironment = () => {
  const required = ['MONGO_URI', 'JWT_SECRET'];
  const missing = required.filter(key => !process.env[key]);
  
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  
  // Validate JWT_SECRET strength
  if (process.env.JWT_SECRET.length < 32) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET must be at least 32 characters long in production');
    }
    console.warn('Warning: JWT_SECRET should be at least 32 characters long for security');
  }
};

// Validate environment on module load
validateEnvironment();

const rawCorsOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
const corsOrigin = rawCorsOrigin.includes(',')
  ? rawCorsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean)
  : rawCorsOrigin;

/**
 * Application configuration object
 */
export const config = {
  // Server configuration
  port: parseInt(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  
  // Database configuration
  mongoUri: process.env.MONGO_URI,
  
  // Authentication configuration
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',
  
  // CORS configuration
  corsOrigin,
  
  // Security configuration
  bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS) || 10,
  
  // File upload configuration (default 5MB to stay safely under MongoDB's 16MB document limit)
  maxFileSize: parseInt(process.env.MAX_FILE_SIZE) || 5 * 1024 * 1024,
  allowedImageTypes: ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'],
};

export default config;