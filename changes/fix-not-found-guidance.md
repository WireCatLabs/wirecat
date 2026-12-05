### Fixed

- **Agents using the wcat skill say "not found" when no record states the asked fact.** On questions the archive
  could not answer, agents answered from a record on the same topic that stated another fact: the new time of a moved
  event when the owner asked for the original one, a message when a call was asked. The skill now has the agent
  answer only from records that state the facts the answer rests on. Without one, the agent says "not found", what it
  searched, and the closest record with how it differs. A judgement worked out from stated facts (free or not, a
  count) still counts, and a record that states the fact is still the answer.
