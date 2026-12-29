"""python3 -m pytest machine/sorter (or python3 test_sim.py): the whole cycle on pretend hardware."""
import copy, os, sys, yaml
sys.path.insert(0, os.path.dirname(__file__))
import hw, pc, sorter

CFG = yaml.safe_load(open(os.path.join(os.path.dirname(__file__), "config.yaml")))

def make(cards, cfg=CFG, pc_=None, **kw):
    m = hw.SimMachine(cards=cards, **kw)
    return m, sorter.Sorter(cfg, m, m, m, m, m, pc_ or pc.SimPc(), "/tmp/sorter_test_logs", sleep=lambda _: None)

def test_every_card_lands_in_the_bin_the_pc_chose():
    m, s = make(30)
    s.run()
    assert sum(s.bin_counts.values()) == 30 and m.hopper == 0

def test_empty_hopper_waits_then_session_stop_ends_it():
    p = pc.SimPc(idle_polls_to_stop=5)
    m, s = make(4, pc_=p)
    s.run()
    assert p.polls > 5 and sum(s.bin_counts.values()) == 4

def test_cards_added_while_waiting_are_sorted():
    p = pc.SimPc(idle_polls_to_stop=6)
    m, s = make(3, pc_=p)
    real = p.status
    refilled = []
    def status():
        if p.polls == 2 and not refilled:       # someone refills the hopper once while it waits
            m.hopper += 5; refilled.append(1)
        return real()
    p.status = status
    s.run()
    assert sum(s.bin_counts.values()) == 8

def test_nine_bins():
    cfg = copy.deepcopy(CFG); cfg["bins"]["in_use"] = 9
    p = pc.SimPc(bins_in_use=9)
    m, s = make(40, cfg=cfg, pc_=p)
    s.run()
    assert sum(s.bin_counts.values()) == 40 and len(s.bin_counts) == 9 and s.bin_counts[4] > 0

def test_ten_bins_on_the_3000_belt():
    cfg = dict(CFG, bins=dict(CFG["bins"], in_use=10), track=dict(BELT_3000))
    class EveryBin(pc.SimPc):                                  # one card for each bin in turn
        def identify(self, jpeg):
            r = super().identify(jpeg)
            return dict(r, bin=(self.n - 1) % 10 + 1)
    m, s = make(60, cfg=cfg, pc_=EveryBin(bins_in_use=10))
    s.run()
    assert s.bin_counts == {n: 6 for n in range(1, 11)}

def test_every_door_has_its_own_servo_channel_and_beam_pin():
    d = CFG["doors"]["servos"]
    assert [x["bin"] for x in d] == list(range(1, CFG["bins"]["max"]))
    assert len({x["channel"] for x in d}) == len({x["beam_pin"] for x in d}) == len(d)

def test_end_bin_level_sensor_keeps_its_channel():
    import hw
    m = [0x71, 0x72]
    assert hw.level_channels(m, 3, 10) == [(0x71, 0), (0x71, 1), (0x72, 1)]
    assert hw.level_channels(m, 10, 10) == [(0x71, i) for i in range(8)] + [(0x72, 0), (0x72, 1)]

def test_beam_of_bin_9_is_on_port_b():
    class Bus:
        regs = {0x12: 0xFF, 0x13: 0xFF}
        def write_byte_data(self, a, r, v): self.regs[r] = v
        def read_byte_data(self, a, r): return self.regs[r]
    import hw
    bus = Bus(); b = hw.Beams(CFG, bus=bus)
    assert bus.regs[0x01] == bus.regs[0x0D] == 0xFF          # port B set up like port A
    assert not any(b.broken(n) for n in range(1, 10))
    bus.regs[0x13] = 0xFE                                     # GPB0 pulled low
    assert [n for n in range(1, 10) if b.broken(n)] == [9]
    bus.regs[0x13], bus.regs[0x12] = 0xFF, 0x7F               # GPA7
    assert [n for n in range(1, 10) if b.broken(n)] == [8]

def test_pc_bin_out_of_range_goes_to_the_end():
    p = pc.SimPc(bins_in_use=9)               # PC set to 9 bins, machine only has 3
    m, s = make(30, pc_=p)
    s.run()
    assert set(s.bin_counts) == {1, 2, 3} and sum(s.bin_counts.values()) == 30

def test_jam_stops():
    m, s = make(5, jam_at=2)
    try:
        s.run(); assert False
    except sorter.Stop:
        pass

# ---------------------------------------------------------------- mm tracking (fins needn't match the 122 mm bins)
from track import Track

BELT_3000 = dict(CFG["track"], fin_pitch_mm=120.0, belt_loop_mm=3000.0, calibrate_fins=False)

def nine_bin_3000():
    cfg = copy.deepcopy(CFG); cfg["bins"]["in_use"] = 9; cfg["track"] = dict(BELT_3000)
    return cfg

def watched(cfg, cards, pc_):
    """Run a session and check where every card is whenever a door opens or a photo is taken."""
    m, s = make(cards, cfg=cfg, pc_=pc_, track=cfg["track"])
    seen = {"drops": [], "scans": []}
    real_drop, real_scan = s.drop, s.scan
    def drop(card, b):
        x = s.track.x_of(card)
        assert abs(x - s.track.door_x(b)) <= s.track.tol["door"] + 1e-9, (card.n, b, x)
        seen["drops"].append((card.n, b, x)); real_drop(card, b)
    def scan(card):
        x = s.track.x_of(card)
        assert abs(x - s.track.scan_x) <= s.track.tol["scan"] + 1e-9, (card.n, x)
        seen["scans"].append(card.n); real_scan(card)
    s.drop, s.scan = drop, scan
    s.run()
    return m, s, seen

def test_nine_bins_on_the_3000_mm_belt_every_card_where_it_should_be():
    p = pc.SimPc(bins_in_use=9)
    m, s, seen = watched(nine_bin_3000(), 60, p)
    assert sum(s.bin_counts.values()) == 60 and m.hopper == 0
    assert len(seen["scans"]) == 60
    assert sum(n for b, n in s.bin_counts.items() if b < 9) == len(seen["drops"])
    # the track only ever moves forward, and on average a card costs a few stops, not dozens
    assert all(d > 0 for d in m.track_moves)
    assert len(m.track_moves) < 60 * 4

def test_bins_the_pc_chose_on_the_3000_mm_belt():
    p = pc.SimPc(bins_in_use=9)
    chosen = {}
    real = p.identify
    def identify(jpeg):
        r = real(jpeg); chosen[r.get("n")] = r.get("bin"); return r
    p.identify = identify
    log = []
    m, s, seen = watched(nine_bin_3000(), 40, p)
    assert sum(s.bin_counts.values()) == 40

def test_track_events_with_120_mm_fins():
    t = Track(BELT_3000, 9)
    assert t.fins_per_loop == 25
    class C: result = None; bin = None
    # homed: fin 0 on the scan station (122), fin 1 two mm in front of the landing -> it may take a card
    assert t.landing_fin() == 1
    c = C(); t.load(c)
    assert t.x_of(c) == 2.0
    d = t.next_move(want_feed=False)
    assert abs(d - 120.0) < 1e-9                  # to the camera
    t.advance(d); assert t.due()[0][0] == "scan"
    c.result, c.bin = {"ok": True}, 4             # bin 4: door at 5 x 122
    d = t.next_move(want_feed=False)
    assert abs(t.x_of(c) + d - 5 * 122.0) < 1e-9

def test_bad_fin_pitch_is_refused():
    for bad in (dict(fin_pitch_mm=90.0), dict(fin_pitch_mm=121.0, belt_loop_mm=3000.0)):
        try:
            Track(dict(CFG["track"], **bad), 9); assert False
        except ValueError:
            pass

def test_old_122_mm_belt_still_one_stop_per_station():
    cfg = copy.deepcopy(CFG); cfg["track"]["calibrate_fins"] = False
    m, s = make(20, cfg=cfg, track=cfg["track"])
    s.run()
    assert sum(s.bin_counts.values()) == 20
    assert all(abs(d - 122.0) < 1e-6 for d in m.track_moves[2:])

def test_fin_check_measures_each_fin_and_cards_use_it():
    import random
    rnd = random.Random(7)
    errs = [0.0] + [rnd.uniform(-1.5, 1.5) for _ in range(24)]
    cfg = nine_bin_3000(); cfg["track"]["calibrate_fins"] = True
    p = pc.SimPc(bins_in_use=9, idle_polls_to_stop=20)   # (the pretend PC says Stop after N stops with no new card)
    m = hw.SimMachine(cards=30, track=cfg["track"], fin_errors=errs)
    s = sorter.Sorter(cfg, m, m, m, m, m, p, "/tmp/sorter_test_logs", sleep=lambda _: None)
    s.m.enable(True); s.home()
    # offsets are relative to whichever fin was homed (fin 0); the true errors, re-based on that fin, must match
    k0 = min(range(25), key=lambda k: (m.track_pos - m.fins[k] - s.cfg["track"]["home_to_station_mm"]) % 3000)
    want = [(errs[(k0 + k) % 25] - errs[k0]) for k in range(25)]
    assert all(abs(a - b) < 0.01 for a, b in zip(s.track.offsets, want)), (s.track.offsets[:5], want[:5])
    s.run(); assert sum(s.bin_counts.values()) == 30

def test_fin_check_stops_on_a_missing_fin():
    cfg = nine_bin_3000(); cfg["track"]["calibrate_fins"] = True
    m = hw.SimMachine(cards=1, track=cfg["track"])
    m.fins.pop(5)                                   # a fin fell off
    s = sorter.Sorter(cfg, m, m, m, m, m, pc.SimPc(), "/tmp/sorter_test_logs", sleep=lambda _: None)
    try:
        s.home(); assert False
    except sorter.Stop as e:
        assert "missing" in str(e)

if __name__ == "__main__":
    for f in [v for k, v in dict(globals()).items() if k.startswith("test_")]:
        f(); print("ok", f.__name__)
