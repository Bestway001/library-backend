FROM node:20-slim

WORKDIR /app

# Install dependencies first (this layer caches, so rebuilds are faster)
COPY package*.json ./
RUN npm install --production

# Copy the rest of the app
COPY . .

# Back4app provides the port via the PORT env var
EXPOSE 5000

CMD ["npm", "start"]