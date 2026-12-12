// Copyright (C) 2017-2026 Smart code 203358507

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { useProfile } from 'stremio/common';
import { formatDate, getMinutesLeft, hidesSpoiler, parseDate } from '../format';
import useMetaLinks from 'stremio/common/useMetaLinks';
import Logo from 'stremio/components/Logo';
import Still from './Still';
import Facts from 'stremio/components/MetaPreview/Facts';
import Description from './Description';
import styles from './Hero.less';

type Props = {
    className?: string,
    metaItem: MetaItemMetaDetails,
    video: Video | null,
    libraryItem: LibraryItem | null,
    compact?: boolean,
    // MyStream: false enquanto a tradução da sinopse não chegou (ela fica invisível, sem pular)
    textReady?: boolean,
    children?: React.ReactNode,
};

const Hero = ({ className, metaItem, video, libraryItem, compact = false, textReady = true, children }: Props) => {
    const { t, i18n } = useTranslation();
    const profile = useProfile();
    const { groups, imdb } = useMetaLinks(metaItem.links);
    const released = parseDate(metaItem.released);
    const minutesLeft = video !== null ? getMinutesLeft(libraryItem, video.id) : null;
    const [expanded, setExpanded] = useState(false);
    const collapsible = compact && groups.length > 0;

    return (
        <div className={classNames(className, styles['hero'], { [styles['compact']]: compact })}>
            {
                video === null ?
                    <React.Fragment>
                        {
                            !compact ?
                                <Logo className={classNames(styles['logo'], { [styles['waiting']]: !textReady })} logo={metaItem.logo} name={metaItem.name} />
                                :
                                null
                        }
                        <Facts
                            className={styles['facts']}
                            items={[
                                metaItem.releaseInfo || (released !== null ? String(released.getFullYear()) : null),
                                metaItem.runtime,
                            ]}
                            imdb={imdb}
                        />
                        <Description className={classNames(styles['description'], { [styles['expanded']]: collapsible && expanded, [styles['waiting']]: !textReady })} text={metaItem.description} />
                        {
                            collapsible ?
                                <Button className={styles['more']} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                                    {t(expanded ? 'SHOW_LESS' : 'SHOW_MORE')}
                                </Button>
                                :
                                null
                        }
                        {/* MyStream: gêneros/elenco viravam botões; a tela do título só tem os botões de assistir,
                            temporada e "Assistir mais tarde". */}
                    </React.Fragment>
                    :
                    <React.Fragment>
                        {
                            !compact ?
                                <React.Fragment>
                                    <Logo className={classNames(styles['logo'], { [styles['waiting']]: !textReady })} logo={metaItem.logo} name={metaItem.name} />
                                    <Still className={styles['still']} thumbnail={video.thumbnail} blurred={hidesSpoiler(video, profile.settings.hideSpoilers)} />
                                    <h1 className={classNames(styles['title'], { [styles['waiting']]: !textReady })}>{video.title || video.id}</h1>
                                </React.Fragment>
                                :
                                null
                        }
                        <Facts
                            className={styles['facts']}
                            items={[
                                formatDate(video.released, i18n.language),
                                metaItem.runtime,
                                minutesLeft !== null ? t('CONTINUE_WATCHING_TIME_LEFT', { minutes: minutesLeft }) : null,
                            ]}
                            imdb={null}
                        />
                        <Description className={classNames(styles['description'], { [styles['waiting']]: !textReady })} text={video.overview || metaItem.description} />
                    </React.Fragment>
            }
            <div className={styles['spacer']} />
            {children}
        </div>
    );
};

export default Hero;
