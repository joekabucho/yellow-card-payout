FROM node:20-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --omit=dev

# Copy source code
COPY app app/
COPY components components/
COPY lib lib/
COPY public public/
COPY workers workers/
COPY next.config.ts .
COPY tsconfig.json .
COPY package.json .

# Build the Next.js app
RUN npx next build

# Expose port
EXPOSE 3000

# Start the Next.js app
CMD ["npm", "start"]
