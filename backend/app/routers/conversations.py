"""Persistent conversation history and real analytics routes."""

import asyncio
from fastapi import APIRouter, HTTPException, Query

from app.database.db import (
    clear_all_conversations,
    delete_conversation,
    get_analytics_summary,
    get_conversation_detail,
    list_conversations,
)

router = APIRouter(tags=["Conversations & Analytics"])


@router.get("/conversations")
async def get_conversations(
    search: str = Query(default="", max_length=200),
    limit: int = Query(default=50, ge=1, le=200),
):
    items = await asyncio.to_thread(list_conversations, search, limit)
    return {"conversations": items, "total": len(items)}


@router.get("/conversations/{conversation_id}")
async def get_single_conversation(conversation_id: str):
    detail = await asyncio.to_thread(get_conversation_detail, conversation_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return detail


@router.delete("/conversations/{conversation_id}")
async def remove_conversation(conversation_id: str):
    deleted = await asyncio.to_thread(delete_conversation, conversation_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"deleted": True, "conversation_id": conversation_id}


@router.delete("/conversations")
async def remove_all_conversations():
    count = await asyncio.to_thread(clear_all_conversations)
    return {"deleted": True, "removed_count": count}


@router.get("/analytics")
async def get_analytics():
    return await asyncio.to_thread(get_analytics_summary)
