// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import useRating from 'stremio/common/useRating';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import ToggleButton from 'stremio/components/ToggleButton';
import styles from './Groups.less';
import RateButton from './RateButton';

export type GroupsProps = {
    inLibrary: boolean,
    onToggleLibrary: () => void,
    watched?: boolean,
    onToggleWatched?: () => void,
    ratingInfo?: Loadable<RatingInfo> | null,
    // séries/animes: Dublado/Legendado escolhido; o botão troca entre os dois
    audio?: 'dub' | 'sub',
    onToggleAudio?: () => void,
};

const WATCH_LATER = { add: 'Assistir mais tarde', saved: 'Salvo em Assistir mais tarde' };
const AUDIO = { dub: 'Dublado', sub: 'Legendado' };
const AUDIO_HINT = { dub: 'Episódios em dublado. OK troca para legendado.', sub: 'Episódios em legendado. OK troca para dublado.' };

type Props = GroupsProps & {
    className: string,
};

const Groups = ({ className, inLibrary, onToggleLibrary, watched, onToggleWatched, ratingInfo = null, audio, onToggleAudio }: Props) => {
    const { t } = useTranslation();
    const { onLiked, onLoved, liked, loved } = useRating(ratingInfo ?? undefined);

    return (
        <React.Fragment>
            <div className={className} role={'group'}>
                {/* MyStream: a biblioteca é a lista "Assistir mais tarde"; botão com texto visível */}
                <Button className={classNames(styles['watch-later'], { [styles['on']]: inLibrary })} aria-pressed={inLibrary} onClick={onToggleLibrary}>
                    <Icon className={styles['watch-later-icon']} name={inLibrary ? 'checkmark' : 'add'} />
                    <span>{inLibrary ? WATCH_LATER.saved : WATCH_LATER.add}</span>
                </Button>
                {
                    audio !== undefined && typeof onToggleAudio === 'function' ?
                        <Button className={styles['watch-later']} title={AUDIO_HINT[audio]} aria-label={AUDIO_HINT[audio]} onClick={onToggleAudio}>
                            <Icon className={styles['watch-later-icon']} name={audio === 'dub' ? 'audio-tracks' : 'subtitles'} />
                            <span>{AUDIO[audio]}</span>
                        </Button>
                        :
                        null
                }
                {
                    typeof onToggleWatched === 'function' ?
                        <ToggleButton
                            variant={'watched'}
                            on={watched === true}
                            label={watched ? t('CTX_MARK_UNWATCHED') : t('CTX_MARK_WATCHED')}
                            onClick={onToggleWatched}
                        />
                        :
                        null
                }
            </div>
            {
                ratingInfo !== null ?
                    <div className={className} role={'group'}>
                        <RateButton
                            icon={'thumbs-up-outline'}
                            fill={'thumbs-up'}
                            on={liked}
                            disabled={ratingInfo.type !== 'Ready'}
                            label={liked ? t('RATING_UNLIKE') : t('RATING_LIKE')}
                            onClick={onLiked}
                        />
                        <RateButton
                            icon={'heart-outline'}
                            fill={'heart'}
                            on={loved}
                            disabled={ratingInfo.type !== 'Ready'}
                            label={loved ? t('RATING_UNLOVE') : t('RATING_LOVE')}
                            onClick={onLoved}
                        />
                    </div>
                    :
                    null
            }
        </React.Fragment>
    );
};

export default Groups;
