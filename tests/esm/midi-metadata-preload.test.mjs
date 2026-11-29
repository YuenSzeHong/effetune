import test from 'node:test';
import assert from 'node:assert/strict';
import { audioContextManagerMetadataMethods } from '../../js/ui/audio-player/audio-context-manager-metadata.js';

const vlq = number => {
    const bytes = [number & 127];
    while ((number >>>= 7)) bytes.unshift((number & 127) | 128);
    return bytes;
};
const meta = (delta, type, bytes) => [...vlq(delta), 255, type, ...vlq(bytes.length), ...bytes];
const lyric = (delta, value) => meta(delta, 5, Buffer.from(value));
const chunk = (tag, bytes) => {
    const header = Buffer.alloc(8);
    header.write(tag, 0, 'latin1');
    header.writeUInt32BE(bytes.length, 4);
    return Buffer.concat([header, Buffer.from(bytes)]);
};

test('MIDI metadata is presented before playback and cached for later selections', async () => {
    const trackEvents = [
        ...lyric(0, '{@LATIN}'),
        ...lyric(0, '{#TITLE=Cache Song}'),
        ...lyric(0, '{#ARTIST=Cache Artist}'),
        ...lyric(0, '{#}'),
        0, 144, 60, 100, ...vlq(960), 128, 60, 0, 0, 255, 47, 0
    ];
    const bytes = Buffer.concat([
        Buffer.from('4d546864000000060000000101e0', 'hex'),
        chunk('MTrk', trackEvents)
    ]);
    const file = new File([bytes], 'cache.mid', { lastModified: 1 });
    const track = { file, name: file.name, meta: {} };
    const calls = { reads: 0, states: [], names: [], media: [], fallback: 0 };
    const owner = {
        ...audioContextManagerMetadataMethods,
        getMetadataRepairHints: () => null,
        isMetadataRequestCurrent: () => true,
        getCurrentState: () => ({ artworkUrl: '' }),
        getDisplayTrackName: value => value.meta?.artist ? `${value.meta.artist} - ${value.meta.title}` : value.meta?.title || value.name,
        updateState: patch => calls.states.push(patch),
        updateTrackNameDisplayText: text => calls.names.push(text),
        updateMediaSessionWithTags: (...args) => calls.media.push(args),
        fallbackToMediaSession: () => calls.fallback++,
        readScoreMetadataBytes: async value => {
            calls.reads++;
            return value.file.arrayBuffer();
        }
    };

    await owner.readScoreMetadata(track, 0, {});
    assert.equal(track.meta.title, 'Cache Song');
    assert.equal(track.meta.artist, 'Cache Artist');
    assert.deepEqual(calls.states.at(-1), { currentTrackName: 'Cache Artist - Cache Song', isTrackPresentationPending: false });
    assert.deepEqual(calls.names, ['Cache Artist - Cache Song']);
    assert.deepEqual(calls.media.at(-1), ['Cache Song', 'Cache Artist', '', '']);

    await owner.readScoreMetadata(track, 0, {});
    assert.equal(calls.reads, 1, 'the same file is parsed only once');
    assert.equal(calls.fallback, 0);
});
