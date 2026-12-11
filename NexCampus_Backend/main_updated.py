
import os
from datetime import datetime, timedelta, timezone
from typing import Optional
from pwdlib import PasswordHash

from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import (
    create_engine, Column, Integer, String, Text,
    DateTime, Boolean, ForeignKey, Float, text
)
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from sqlalchemy.exc import IntegrityError

from jose import jwt, JWTError
from pwdlib import PasswordHash

password_hash = PasswordHash.recommended()
# CONFIGURATION

DATABASE_URL = os.environ["DATABASE_URL"]
SECRET_KEY = os.environ["JWT_SECRET_KEY"]

ALGORITHM = "HS256"
TOKEN_MINUTES = 60

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=300,
    pool_timeout=20,
    connect_args={"connect_timeout": 10}
)
SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False
)

Base = declarative_base()
password_hash = PasswordHash.recommended()
bearer_scheme = HTTPBearer(auto_error=False)

app = FastAPI(
    title="NexCampus API",
    description="Student, Admin and Canteen Portals",
    version="2.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"]
)


# DATABASE MODELS

class Student(Base):
    __tablename__ = "students"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password = Column(String(255), nullable=False)
    department = Column(String(100), nullable=True)
    is_admin = Column(Boolean, default=False, nullable=False)


class Announcement(Base):
    __tablename__ = "announcements"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    message = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class CanteenIssue(Base):
    __tablename__ = "canteen_issues"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=False)
    description = Column(Text, nullable=False)
    status = Column(String(30), default="Pending", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class CanteenStaff(Base):
    __tablename__ = "canteen_staff"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)


class MenuItem(Base):
    __tablename__ = "canteen_menu"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    price = Column(Float, nullable=False)
    is_available = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


# Create new tables without deleting existing data.
Base.metadata.create_all(bind=engine)


# REQUEST MODELS

class RegisterInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    department: Optional[str] = Field(default=None, max_length=100)


class LoginInput(BaseModel):
    email: EmailStr
    password: str


class AnnouncementInput(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    message: str = Field(min_length=1, max_length=10000)


class IssueInput(BaseModel):
    description: str = Field(min_length=3, max_length=2000)


class IssueStatusInput(BaseModel):
    status: str


class MenuItemInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: Optional[str] = None
    price: float = Field(gt=0)
    is_available: bool = True


class MenuItemUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    price: Optional[float] = Field(default=None, gt=0)
    is_available: Optional[bool] = None


# DATABASE SESSION

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# JWT AUTHENTICATION

def create_token(user_id: int, role: str = "student"):
    expiry = datetime.now(timezone.utc) + timedelta(minutes=TOKEN_MINUTES)

    return jwt.encode(
        {
            "sub": str(user_id),
            "role": role,
            "exp": expiry
        },
        SECRET_KEY,
        algorithm=ALGORITHM
    )


def decode_token(credentials):
    if credentials is None:
        raise HTTPException(status_code=401, detail="Please log in")

    try:
        payload = jwt.decode(
            credentials.credentials,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )
        return int(payload["sub"]), payload.get("role", "student")

    except (JWTError, ValueError, KeyError, TypeError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")


def get_current_student(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db)
):
    user_id, role = decode_token(credentials)

    if role not in ("student", "admin"):
        raise HTTPException(status_code=403, detail="Student access required")

    student = db.query(Student).filter(Student.id == user_id).first()

    if student is None:
        raise HTTPException(status_code=401, detail="Student account not found")

    return student


def require_admin(
    student: Student = Depends(get_current_student)
):
    if not student.is_admin:
        raise HTTPException(status_code=403, detail="Administrator access required")

    return student


def get_current_canteen(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db)
):
    staff_id, role = decode_token(credentials)

    if role != "canteen":
        raise HTTPException(status_code=403, detail="Canteen staff access required")

    staff = db.query(CanteenStaff).filter(
        CanteenStaff.id == staff_id,
        CanteenStaff.is_active == True
    ).first()

    if staff is None:
        raise HTTPException(status_code=401, detail="Canteen account not found")

    return staff


# HOME AND HEALTH

@app.get("/")
def home():
    return {
        "app": "NexCampus",
        "message": "Welcome to NexCampus!",
        "status": "Backend is running"
    }


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/db-check")
def db_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        return {
            "status": "success",
            "message": "MySQL connected successfully"
        }
    except Exception:
        raise HTTPException(status_code=503, detail="Database connection failed")


# STUDENT REGISTRATION

@app.post("/auth/register", status_code=201)
def register(data: RegisterInput, db: Session = Depends(get_db)):
    email = str(data.email).lower()

    existing = db.query(Student).filter(Student.email == email).first()

    if existing:
        raise HTTPException(status_code=409, detail="Email already registered")

    student = Student(
        name=data.name.strip(),
        email=email,
        password=password_hash.hash(data.password),
        department=data.department
    )

    db.add(student)

    try:
        db.commit()
        db.refresh(student)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email already registered")

    return {
        "message": "Registration successful",
        "student_id": student.id
    }


# STUDENT LOGIN

@app.post("/auth/login")
def student_login(data: LoginInput, db: Session = Depends(get_db)):
    email = str(data.email).lower()
    student = db.query(Student).filter(Student.email == email).first()

    if (
        student is None
        or student.is_admin
        or not password_hash.verify(data.password, student.password)
    ):
        raise HTTPException(status_code=401, detail="Invalid student email or password")

    token = create_token(student.id, "student")

    return {
        "access_token": token,
        "token_type": "bearer",
        "student": {
            "id": student.id,
            "name": student.name,
            "email": student.email,
            "department": student.department
        }
    }


# ADMIN LOGIN

@app.post("/auth/admin/login")
def admin_login(data: LoginInput, db: Session = Depends(get_db)):
    email = str(data.email).lower()
    admin = db.query(Student).filter(Student.email == email).first()

    if (
        admin is None
        or not admin.is_admin
        or not password_hash.verify(data.password, admin.password)
    ):
        raise HTTPException(status_code=401, detail="Invalid administrator email or password")

    token = create_token(admin.id, "admin")

    return {
        "access_token": token,
        "token_type": "bearer",
        "admin": {
            "id": admin.id,
            "name": admin.name,
            "email": admin.email
        }
    }


# CANTEEN STAFF LOGIN

@app.post("/auth/canteen/login")
def canteen_login(data: LoginInput, db: Session = Depends(get_db)):
    email = str(data.email).lower()

    staff = db.query(CanteenStaff).filter(
        CanteenStaff.email == email,
        CanteenStaff.is_active == True
    ).first()

    if staff is None or not password_hash.verify(data.password, staff.password):
        raise HTTPException(status_code=401, detail="Invalid canteen staff email or password")

    token = create_token(staff.id, "canteen")

    return {
        "access_token": token,
        "token_type": "bearer",
        "staff": {
            "id": staff.id,
            "name": staff.name,
            "email": staff.email
        }
    }


# STUDENT PROFILE

@app.get("/students/me")
def my_profile(student: Student = Depends(get_current_student)):
    if student.is_admin:
        raise HTTPException(status_code=403, detail="Student portal access required")

    return {
        "id": student.id,
        "name": student.name,
        "email": student.email,
        "department": student.department
    }

# ANNOUNCEMENTS

@app.get("/announcements")
def get_announcements(db: Session = Depends(get_db)):
    items = db.query(Announcement).order_by(
        Announcement.id.desc()
    ).all()

    return [
        {
            "id": item.id,
            "title": item.title,
            "message": item.message,
            "created_at": item.created_at.isoformat()
        }
        for item in items
    ]


@app.post("/announcements", status_code=201)
def add_announcement(
    data: AnnouncementInput,
    db: Session = Depends(get_db),
    admin: Student = Depends(require_admin)
):
    item = Announcement(
        title=data.title.strip(),
        message=data.message.strip()
    )

    db.add(item)
    db.commit()
    db.refresh(item)

    return {
        "message": "Announcement created",
        "id": item.id
    }


@app.delete("/announcements/{announcement_id}")
def delete_announcement(
    announcement_id: int,
    db: Session = Depends(get_db),
    admin: Student = Depends(require_admin)
):
    item = db.query(Announcement).filter(
        Announcement.id == announcement_id
    ).first()

    if item is None:
        raise HTTPException(status_code=404, detail="Announcement not found")

    db.delete(item)
    db.commit()

    return {"message": "Announcement deleted"}


# CANTEEN MENU - VIEW

@app.get("/canteen/menu")
def get_canteen_menu(db: Session = Depends(get_db)):
    items = db.query(MenuItem).order_by(MenuItem.id.desc()).all()

    return [
        {
            "id": item.id,
            "name": item.name,
            "description": item.description,
            "price": item.price,
            "is_available": item.is_available
        }
        for item in items
    ]


# CANTEEN MENU - ADD

@app.post("/canteen/staff/menu", status_code=201)
def add_menu_item(
    data: MenuItemInput,
    db: Session = Depends(get_db),
    staff: CanteenStaff = Depends(get_current_canteen)
):
    item = MenuItem(
        name=data.name.strip(),
        description=data.description,
        price=data.price,
        is_available=data.is_available
    )

    db.add(item)
    db.commit()
    db.refresh(item)

    return {
        "message": "Menu item added successfully",
        "id": item.id
    }


# CANTEEN MENU - EDIT

@app.patch("/canteen/staff/menu/{item_id}")
def update_menu_item(
    item_id: int,
    data: MenuItemUpdate,
    db: Session = Depends(get_db),
    staff: CanteenStaff = Depends(get_current_canteen)
):
    item = db.query(MenuItem).filter(
        MenuItem.id == item_id
    ).first()

    if item is None:
        raise HTTPException(status_code=404, detail="Menu item not found")

    updates = data.model_dump(exclude_unset=True)

    for key, value in updates.items():
        setattr(item, key, value)

    db.commit()
    db.refresh(item)

    return {"message": "Menu item updated successfully"}


# CANTEEN MENU - DELETE

@app.delete("/canteen/staff/menu/{item_id}")
def delete_menu_item(
    item_id: int,
    db: Session = Depends(get_db),
    staff: CanteenStaff = Depends(get_current_canteen)
):
    item = db.query(MenuItem).filter(
        MenuItem.id == item_id
    ).first()

    if item is None:
        raise HTTPException(status_code=404, detail="Menu item not found")

    db.delete(item)
    db.commit()

    return {"message": "Menu item deleted successfully"}

# STUDENT - SUBMIT COMPLAINT

@app.post("/canteen/issues", status_code=201)
def report_issue(
    data: IssueInput,
    db: Session = Depends(get_db),
    student: Student = Depends(get_current_student)
):
    if student.is_admin:
        raise HTTPException(status_code=403, detail="Student access required")

    issue = CanteenIssue(
        student_id=student.id,
        description=data.description.strip()
    )

    db.add(issue)
    db.commit()
    db.refresh(issue)

    return {
        "message": "Complaint submitted successfully",
        "issue_id": issue.id,
        "status": issue.status
    }


# STUDENT - VIEW OWN COMPLAINTS

@app.get("/canteen/issues/my")
def my_issues(
    db: Session = Depends(get_db),
    student: Student = Depends(get_current_student)
):
    if student.is_admin:
        raise HTTPException(status_code=403, detail="Student access required")

    items = db.query(CanteenIssue).filter(
        CanteenIssue.student_id == student.id
    ).order_by(CanteenIssue.id.desc()).all()

    return [
        {
            "id": item.id,
            "description": item.description,
            "status": item.status,
            "created_at": item.created_at.isoformat()
        }
        for item in items
    ]


# CANTEEN STAFF - VIEW ALL COMPLAINTS

@app.get("/canteen/staff/issues")
@app.get("/admin/canteen/issues")
def all_issues(
    db: Session = Depends(get_db),
    staff: CanteenStaff = Depends(get_current_canteen)
):
    items = db.query(CanteenIssue).order_by(
        CanteenIssue.id.desc()
    ).all()

    return [
        {
            "id": item.id,
            "student_id": item.student_id,
            "description": item.description,
            "status": item.status,
            "created_at": item.created_at.isoformat()
        }
        for item in items
    ]


# CANTEEN STAFF - UPDATE COMPLAINT STATUS

@app.patch("/canteen/staff/issues/{issue_id}/status")
def update_issue_status(
    issue_id: int,
    data: IssueStatusInput,
    db: Session = Depends(get_db),
    staff: CanteenStaff = Depends(get_current_canteen)
):
    allowed_statuses = {
        "Pending",
        "In Progress",
        "Resolved",
        "Rejected"
    }

    new_status = data.status.strip().title()

    if new_status not in allowed_statuses:
        raise HTTPException(
            status_code=400,
            detail="Choose Pending, In Progress, Resolved, or Rejected"
        )

    issue = db.query(CanteenIssue).filter(
        CanteenIssue.id == issue_id
    ).first()

    if issue is None:
        raise HTTPException(status_code=404, detail="Complaint not found")

    issue.status = new_status
    db.commit()
    db.refresh(issue)

    return {
        "message": "Complaint status updated",
        "issue_id": issue.id,
        "status": issue.status
    }


# ADMIN - VIEW OVERALL REPORTS

@app.get("/admin/reports")
def admin_reports(
    db: Session = Depends(get_db),
    admin: Student = Depends(require_admin)
):
    return {
        "total_students": db.query(Student).filter(
            Student.is_admin == False
        ).count(),

        "total_announcements": db.query(Announcement).count(),

        "total_complaints": db.query(CanteenIssue).count(),

        "pending_complaints": db.query(CanteenIssue).filter(
            CanteenIssue.status == "Pending"
        ).count(),

        "resolved_complaints": db.query(CanteenIssue).filter(
            CanteenIssue.status == "Resolved"
        ).count(),

        "total_menu_items": db.query(MenuItem).count()
    }
