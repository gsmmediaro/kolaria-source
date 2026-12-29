-- External-content FTS5 index over mcp_tool_index.search_text. The base table
-- keeps an implicit rowid (it is not WITHOUT ROWID); triggers keep the index
-- in sync, and 'rebuild' covers rows present before this migration ran.
CREATE VIRTUAL TABLE `mcp_tool_index_fts` USING fts5(
	search_text,
	content='mcp_tool_index',
	content_rowid='rowid'
);
--> statement-breakpoint
CREATE TRIGGER `mcp_tool_index_fts_after_insert` AFTER INSERT ON `mcp_tool_index` BEGIN
	INSERT INTO `mcp_tool_index_fts`(rowid, search_text) VALUES (new.rowid, new.search_text);
END;
--> statement-breakpoint
CREATE TRIGGER `mcp_tool_index_fts_after_update` AFTER UPDATE ON `mcp_tool_index` BEGIN
	INSERT INTO `mcp_tool_index_fts`(`mcp_tool_index_fts`, rowid, search_text) VALUES ('delete', old.rowid, old.search_text);
	INSERT INTO `mcp_tool_index_fts`(rowid, search_text) VALUES (new.rowid, new.search_text);
END;
--> statement-breakpoint
CREATE TRIGGER `mcp_tool_index_fts_after_delete` AFTER DELETE ON `mcp_tool_index` BEGIN
	INSERT INTO `mcp_tool_index_fts`(`mcp_tool_index_fts`, rowid, search_text) VALUES ('delete', old.rowid, old.search_text);
END;
--> statement-breakpoint
INSERT INTO `mcp_tool_index_fts`(`mcp_tool_index_fts`) VALUES ('rebuild');
