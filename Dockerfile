FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps

# Copy source code
COPY . .

# Expose app port
EXPOSE 8086

# Generate Prisma client
RUN npx prisma generate

# Start the app — K8s will inject env variables
CMD ["npm", "start"]
