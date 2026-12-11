process.env.JIRA_LOCAL_MODE = 'true';
/** @type {import('next').NextConfig} */
module.exports = {
  outputFileTracingRoot: __dirname,
  poweredByHeader: false,
  images: { unoptimized: true },
  allowedDevOrigins: ['127.0.0.1'],
};
