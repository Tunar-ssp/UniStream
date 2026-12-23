import json

import pytest
from fastapi.testclient import TestClient

import server


@pytest.fixture()
def client():
    server._reset_state_for_tests()
    with TestClient(server.app) as c:
        yield c


def _hello(ws, role="student"):
    ws.send_text(json.dumps({"type": "viewer", "role": role}))
    return json.loads(ws.receive_text())


def _hello_streamer(ws):
    ws.send_text(json.dumps({"type": "streamer"}))
    return json.loads(ws.receive_text())


def test_welcome_student(client):
    with client.websocket_connect("/ws") as ws:
        msg = _hello(ws, "student")
        assert msg["type"] == "welcome"
        assert msg["role"] == "student"
        assert msg["peer_id"].startswith("student-")


def test_welcome_teacher_ui(client):
    with client.websocket_connect("/ws") as ws:
        msg = _hello(ws, "teacher")
        assert msg["type"] == "welcome"
        assert msg["role"] == "teacher"
        assert msg["peer_id"].startswith("teacher_ui-")


def test_welcome_streamer_sets_presenter(client):
    with client.websocket_connect("/ws") as streamer_ws:
        msg = _hello_streamer(streamer_ws)
        assert msg["type"] == "welcome"
        assert msg["peer_id"] == "teacher"
        assert msg["presenter"] == "teacher"


def test_unique_peer_ids_same_ip(client):
    with client.websocket_connect("/ws") as ws1:
        m1 = _hello(ws1, "student")
        with client.websocket_connect("/ws") as ws2:
            m2 = _hello(ws2, "student")
            assert m1["peer_id"] != m2["peer_id"]


def test_peer_joined_broadcast(client):
    with client.websocket_connect("/ws") as ws1:
        m1 = _hello(ws1, "student")
        with client.websocket_connect("/ws") as ws2:
            _ = _hello(ws2, "student")
            evt = json.loads(ws1.receive_text())
            assert evt["type"] == "peer_joined"
            assert evt["peer_id"].startswith("student-")
            assert evt["peer_id"] != m1["peer_id"]


def test_peer_left_broadcast(client):
    with client.websocket_connect("/ws") as ws1:
        _ = _hello(ws1, "student")
        with client.websocket_connect("/ws") as ws2:
            m2 = _hello(ws2, "student")
        evt = json.loads(ws1.receive_text())
        assert evt["type"] == "peer_joined"
        evt2 = json.loads(ws1.receive_text())
        assert evt2["type"] == "peer_left"
        assert evt2["peer_id"] == m2["peer_id"]


def test_route_offer_answer_ice(client):
    with client.websocket_connect("/ws") as a:
        ma = _hello(a, "student")
        with client.websocket_connect("/ws") as b:
            mb = _hello(b, "student")
            _ = json.loads(a.receive_text())
            a.send_text(json.dumps({"type": "offer", "target": mb["peer_id"], "data": "sdp-offer"}))
            routed = json.loads(b.receive_text())
            assert routed["type"] == "offer"
            assert routed["source"] == ma["peer_id"]
            assert routed["data"] == "sdp-offer"

            b.send_text(json.dumps({"type": "answer", "target": ma["peer_id"], "data": "sdp-answer"}))
            routed2 = json.loads(a.receive_text())
            assert routed2["type"] == "answer"
            assert routed2["source"] == mb["peer_id"]

            a.send_text(json.dumps({"type": "ice", "target": mb["peer_id"], "data": {"candidate": "cand", "sdpMid": "0"}}))
            routed3 = json.loads(b.receive_text())
            assert routed3["type"] == "ice"
            assert routed3["source"] == ma["peer_id"]


def test_set_resolution_forward_to_streamer(client):
    with client.websocket_connect("/ws") as teacher_ui:
        _ = _hello(teacher_ui, "teacher")
        with client.websocket_connect("/ws") as streamer_ws:
            _ = _hello_streamer(streamer_ws)
            teacher_ui.send_text(json.dumps({"type": "set_resolution", "target": "teacher", "res": "720p"}))
            msg = _next(streamer_ws, "set_resolution")
            assert msg["res"] == "720p"


def test_request_share_routed_to_teacher_ui(client):
    with client.websocket_connect("/ws") as teacher_ui:
        _ = _hello(teacher_ui, "teacher")
        with client.websocket_connect("/ws") as student:
            ms = _hello(student, "student")
            _ = json.loads(teacher_ui.receive_text())
            student.send_text(json.dumps({"type": "request_share"}))
            req = json.loads(teacher_ui.receive_text())
            assert req["type"] == "request_share"
            assert req["source"] == ms["peer_id"]


def test_grant_share_only_teacher_can_send(client):
    with client.websocket_connect("/ws") as teacher_ui:
        mt = _hello(teacher_ui, "teacher")
        with client.websocket_connect("/ws") as student:
            ms = _hello(student, "student")
            _ = json.loads(teacher_ui.receive_text())

            student.send_text(json.dumps({"type": "grant_share", "target": mt["peer_id"], "mode": "show_all"}))
            teacher_ui.send_text(json.dumps({"type": "grant_share", "target": ms["peer_id"], "mode": "show_all"}))
            assert _next(student, "grant_share")["mode"] == "show_all"
            # The student's own attempt was dropped, so this is the first thing the teacher sees.
            assert json.loads(teacher_ui.receive_text()) == {"type": "presenter_changed", "presenter": ms["peer_id"]}


def test_invalid_hello_type_closes(client):
    with pytest.raises(Exception):
        with client.websocket_connect("/ws") as ws:
            ws.send_text(json.dumps({"type": "nope"}))
            ws.receive_text()


def test_bad_json_message_ignored(client):
    with client.websocket_connect("/ws") as ws:
        _ = _hello(ws, "student")
        ws.send_text("not-json")

        with client.websocket_connect("/ws") as ws2:
            _ = _hello(ws2, "student")
            evt = json.loads(ws.receive_text())
            assert evt["type"] == "peer_joined"


def test_client_id_reconnect_reuses_peer_id(client):
    with client.websocket_connect("/ws") as ws1:
        ws1.send_text(json.dumps({"type": "viewer", "role": "student", "client_id": "cid-1"}))
        m1 = json.loads(ws1.receive_text())
        assert m1["type"] == "welcome"

        with client.websocket_connect("/ws") as ws2:
            ws2.send_text(json.dumps({"type": "viewer", "role": "student", "client_id": "cid-1"}))
            m2 = json.loads(ws2.receive_text())
            assert m2["peer_id"] == m1["peer_id"]


def test_client_id_reconnect_no_fake_join_or_leave(client):
    with client.websocket_connect("/ws") as observer:
        _ = _hello(observer, "student")

        with client.websocket_connect("/ws") as ws1:
            ws1.send_text(json.dumps({"type": "viewer", "role": "student", "client_id": "cid-2"}))
            m1 = json.loads(ws1.receive_text())
            joined = json.loads(observer.receive_text())
            assert joined["type"] == "peer_joined"
            assert joined["peer_id"] == m1["peer_id"]

            with client.websocket_connect("/ws") as ws2:
                ws2.send_text(json.dumps({"type": "viewer", "role": "student", "client_id": "cid-2"}))
                m2 = json.loads(ws2.receive_text())
                assert m2["peer_id"] == m1["peer_id"]

            left = json.loads(observer.receive_text())
            assert left["type"] == "peer_left"
            assert left["peer_id"] == m1["peer_id"]


def test_chat_broadcast_reaches_other_peers(client):
    with client.websocket_connect("/ws") as a:
        ma = _hello(a, "student")
        with client.websocket_connect("/ws") as b:
            _ = _hello(b, "student")
            _ = json.loads(a.receive_text())
            a.send_text(json.dumps({"type": "chat_broadcast", "text": "hi", "name": "Alice"}))
            msg = json.loads(b.receive_text())
            assert msg["type"] == "chat"
            assert msg["text"] == "hi"
            assert msg["name"] == "Alice"


def test_chat_broadcast_excludes_sender(client):
    with client.websocket_connect("/ws") as a:
        _ = _hello(a, "student")
        a.send_text(json.dumps({"type": "chat_broadcast", "text": "hi"}))

        with client.websocket_connect("/ws") as b:
            _ = _hello(b, "student")
            evt = json.loads(a.receive_text())
            assert evt["type"] == "peer_joined"


def test_make_presenter_only_teacher_allowed(client):
    with client.websocket_connect("/ws") as teacher_ui:
        _ = _hello(teacher_ui, "teacher")
        with client.websocket_connect("/ws") as student:
            ms = _hello(student, "student")
            _ = json.loads(teacher_ui.receive_text())

            # Student tries to make themselves presenter (should be ignored)
            student.send_text(json.dumps({"type": "make_presenter", "peer_id": ms["peer_id"]}))
            # No broadcast should happen, teacher gets nothing new
            # Just verify the request is processed without error by sending another valid message
            student.send_text(json.dumps({"type": "chat_broadcast", "text": "hello"}))
            msg = json.loads(teacher_ui.receive_text())
            assert msg["type"] == "chat"


def test_make_presenter_broadcasts_presenter_changed(client):
    with client.websocket_connect("/ws") as teacher_ui:
        _ = _hello(teacher_ui, "teacher")
        with client.websocket_connect("/ws") as student:
            ms = _hello(student, "student")
            _ = json.loads(teacher_ui.receive_text())

            teacher_ui.send_text(json.dumps({"type": "make_presenter", "peer_id": ms["peer_id"]}))
            msg = json.loads(student.receive_text())
            assert msg["type"] == "presenter_changed"
            assert msg["presenter"] == ms["peer_id"]


def test_request_share_no_teacher_ui_is_noop(client):
    with client.websocket_connect("/ws") as student:
        _ = _hello(student, "student")
        student.send_text(json.dumps({"type": "request_share"}))


def test_route_to_missing_target_is_ignored(client):
    with client.websocket_connect("/ws") as a:
        _ = _hello(a, "student")
        a.send_text(json.dumps({"type": "offer", "target": "missing-peer", "data": "sdp"}))


def test_teacher_ui_ids_are_unique(client):
    with client.websocket_connect("/ws") as t1:
        m1 = _hello(t1, "teacher")
        with client.websocket_connect("/ws") as t2:
            m2 = _hello(t2, "teacher")
            assert m1["peer_id"] != m2["peer_id"]


def _next(ws, msg_type):
    """Read messages until one of the given type arrives."""
    while True:
        msg = json.loads(ws.receive_text())
        if msg["type"] == msg_type:
            return msg


def test_viewer_who_came_early_gets_stream_when_streamer_starts(client):
    with client.websocket_connect("/ws") as student:
        ms = _hello(student)
        with client.websocket_connect("/ws") as streamer:
            _ = _hello_streamer(streamer)
            assert _next(streamer, "viewer-joined")["viewerId"] == ms["peer_id"]
            assert _next(student, "presenter_changed")["presenter"] == "teacher"


def test_stream_returns_after_teacher_stops_presenting(client):
    with client.websocket_connect("/ws") as streamer:
        _ = _hello_streamer(streamer)
        with client.websocket_connect("/ws") as teacher_ui:
            mt = _hello(teacher_ui, "teacher")
            _ = _next(streamer, "viewer-joined")
            teacher_ui.send_text(json.dumps({"type": "make_presenter", "peer_id": mt["peer_id"]}))
            assert _next(teacher_ui, "presenter_changed")["presenter"] == mt["peer_id"]
            teacher_ui.send_text(json.dumps({"type": "stop_presenting"}))
            assert _next(teacher_ui, "presenter_changed")["presenter"] == "teacher"
            assert _next(streamer, "viewer-joined")["viewerId"] == mt["peer_id"]


def test_refreshed_page_gets_stream_again(client):
    hello = json.dumps({"type": "viewer", "role": "student", "client_id": "cid-3"})
    with client.websocket_connect("/ws") as streamer:
        _ = _hello_streamer(streamer)
        with client.websocket_connect("/ws") as old:
            old.send_text(hello)
            pid = json.loads(old.receive_text())["peer_id"]
            assert _next(streamer, "viewer-joined")["viewerId"] == pid
            with client.websocket_connect("/ws") as new:
                new.send_text(hello)
                assert _next(streamer, "viewer-joined")["viewerId"] == pid


def test_students_cannot_change_quality(client):
    with client.websocket_connect("/ws") as streamer:
        _ = _hello_streamer(streamer)
        with client.websocket_connect("/ws") as teacher_ui, client.websocket_connect("/ws") as student:
            _ = _hello(teacher_ui, "teacher")
            _ = _hello(student)
            student.send_text(json.dumps({"type": "set_resolution", "target": "teacher", "res": "480p"}))
            student.send_text(json.dumps({"type": "chat_broadcast", "text": "done"}))
            assert _next(teacher_ui, "chat")["text"] == "done"
            teacher_ui.send_text(json.dumps({"type": "set_resolution", "target": "teacher", "res": "720p"}))
            assert _next(streamer, "set_resolution")["res"] == "720p"


def test_info_gives_student_address(client):
    assert client.get("/info").json()["student_url"].startswith("http://")
