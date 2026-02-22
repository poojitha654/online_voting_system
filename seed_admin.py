
import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
import os
from dotenv import load_dotenv
from pathlib import Path
import bcrypt
import uuid
from datetime import datetime, timezone

# Load environment variables
load_dotenv(dotenv_path=Path(__file__).parent / "backend" / ".env", override=True)

MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.getenv("DB_NAME", "smartballot")

def hash_password(password: str) -> str:
    """Hash password using bcrypt"""
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')

async def seed_admin():
    print("Connecting to MongoDB...")
    
    # Retry logic
    max_retries = 5
    for i in range(max_retries):
        try:
            client = AsyncIOMotorClient(MONGO_URL, serverSelectionTimeoutMS=2000)
            await client.server_info() # Trigger connection
            break
        except Exception as e:
            if i == max_retries - 1:
                print(f"Failed to connect to MongoDB after {max_retries} attempts.")
                print("Please ensure MongoDB is running (net start MongoDB).")
                return
            print(f"Connection failed (attempt {i+1}/{max_retries}). Retrying in 2s...")
            await asyncio.sleep(2)

    db = client[DB_NAME]
    
    admin_email = "admin@voting.gov.in"
    
    # Check if admin exists
    existing_admin = await db.admins.find_one({"email": admin_email})
    
    if existing_admin:
        print(f"Admin already exists: {admin_email}")
    else:
        print(f"Creating admin user: {admin_email}")
        admin_id = str(uuid.uuid4())
        hashed_pwd = hash_password("admin123")
        
        admin_doc = {
            "id": admin_id,
            "email": admin_email,
            "password_hash": hashed_pwd,
            "name": "System Admin",
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        
        await db.admins.insert_one(admin_doc)
        print("Admin user created successfully!")
        print("Email: admin@voting.gov.in")
        print("Password: admin123")
        
    client.close()

if __name__ == "__main__":
    asyncio.run(seed_admin())
