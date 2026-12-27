CREATE EXTENSION IF NOT EXISTS kyber;

CREATE TABLE rooms (
    slug text PRIMARY KEY,
    title text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE messages (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room text NOT NULL REFERENCES rooms(slug) ON DELETE CASCADE,
    author text NOT NULL,
    body text NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now(),
    edited_at timestamptz
);

CREATE INDEX idx_messages_room_feed ON messages (room, sent_at DESC, id DESC);
CREATE INDEX idx_messages_room ON messages (room);

CREATE UNLOGGED TABLE room_presence (
    client_id text PRIMARY KEY,
    room text NOT NULL REFERENCES rooms(slug) ON DELETE CASCADE,
    nickname text NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE INDEX idx_room_presence_room ON room_presence (room, nickname, client_id);
CREATE INDEX idx_room_presence_expires ON room_presence (expires_at);

CREATE UNLOGGED TABLE typing_indicators (
    client_id text NOT NULL,
    room text NOT NULL REFERENCES rooms(slug) ON DELETE CASCADE,
    nickname text NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (client_id, room)
);

CREATE INDEX idx_typing_indicators_room ON typing_indicators (room, nickname, client_id);
CREATE INDEX idx_typing_indicators_expires ON typing_indicators (expires_at);

SELECT kyber.track('room_presence');
SELECT kyber.expiry('room_presence', 'expires_at');
SELECT kyber.track('typing_indicators');
SELECT kyber.expiry('typing_indicators', 'expires_at');

INSERT INTO rooms (slug, title) VALUES
    ('geral', 'Geral'),
    ('kyber-lab', 'Kyber Lab'),
    ('random', 'Random')
ON CONFLICT DO NOTHING;

INSERT INTO messages (room, author, body) VALUES
    ('geral', 'Kyber Bot', 'Bem-vindo ao chat Kyber!'),
    ('geral', 'Kyber Bot', 'Envie uma mensagem para ver as atualizações ao vivo.');
