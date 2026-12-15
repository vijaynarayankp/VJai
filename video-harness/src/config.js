import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export const config = {
  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY || '',
    baseUrl: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
  },
  server: {
    port: parseInt(process.env.PORT || '3000', 10),
    host: process.env.HOST || 'localhost',
  },
  limits: {
    defaultProjectBudget: parseFloat(process.env.DEFAULT_PROJECT_BUDGET || '50.00'),
    dailySpendLimit: parseFloat(process.env.DAILY_SPEND_LIMIT || '100.00'),
  },
  paths: {
    projectsDir: process.env.PROJECTS_DIR || './projects',
    logsDir: process.env.LOGS_DIR || './logs',
  },
};

export function validateConfig() {
  const errors = [];
  if (!config.openrouter.apiKey || config.openrouter.apiKey === 'your_openrouter_api_key_here') {
    errors.push('OPENROUTER_API_KEY is not set. Copy .env.example to .env and add your key.');
  }
  return errors;
}
