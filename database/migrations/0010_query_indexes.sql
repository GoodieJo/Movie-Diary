-- Additive only. Existing diary rows, IDs, ratings and image URLs remain untouched.
CREATE INDEX IF NOT EXISTS idx_entries_watched_id ON diary_entries(watched_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_entries_movie_id ON diary_entries(movie_id);
CREATE INDEX IF NOT EXISTS idx_movies_tmdb_media ON movies(tmdb_id, media_type);
CREATE INDEX IF NOT EXISTS idx_movies_genre ON movies(genre);
CREATE INDEX IF NOT EXISTS idx_photos_entry_id ON photos(entry_id);
CREATE INDEX IF NOT EXISTS idx_album_created_id ON album_photos(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_album_favorite_created_id ON album_photos(favorite DESC, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_episode_entry_number ON episodes(entry_id, episode_number);
