from pydantic import BaseModel, Field


class Credentials(BaseModel):
    name: str = Field(min_length=3, max_length=30)
    password: str = Field(min_length=8, max_length=128)


class Message(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


class Snapshot(BaseModel):
    revision: int = Field(ge=0)
    data: dict


class Complete(BaseModel):
    session_id: str = Field(min_length=1, max_length=120)
    seconds: float = Field(ge=30, le=86400)
    started_at: float = Field(gt=0)


class MissionInput(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    goal: int = Field(ge=1, le=100)
